import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { sql } from "drizzle-orm";
import { db } from "../src/lib/db";
import type { Point } from "../src/lib/pokemon/offer";
import { filePattern } from "./pokemonArchive";
import { OfferBatch } from "./pokemonObservations";

type Stamp = { segment: string; start: number; end: number };

// Advancing a cursor separately from the rows can lose a single-sample offer.
// Only one projector can commit a segment, even across a worker restart.
export async function writeOffers(batch: OfferBatch, cursor: Stamp) {
  return db().transaction(async (tx) => {
    const { rows: moved } = await tx.execute(sql`
      insert into pokemon_archive_offsets as o(segment,bytes) values (${cursor.segment},${cursor.end})
      on conflict(segment) do update set bytes=excluded.bytes where o.bytes=${cursor.start}
      returning bytes`);
    if (!moved.length) throw new Error("Archive cursor changed");
    const keys = [...batch.runs.values()].map(([p]) => ({ listing: p.listing, track: p.track }));
    if (keys.length) {
      const { rows } = await tx.execute<Point>(sql`
        select h.listing,h.track,h.route,h.state,h.merchant,h.seller,h.cents,
          (extract(epoch from h.first_at)*1000)::float8 as first,
          (extract(epoch from h.last_at)*1000)::float8 as last,
          (extract(epoch from h.starts_at)*1000)::float8 as starts,
          (extract(epoch from h.ends_at)*1000)::float8 as ends
        from jsonb_to_recordset(${JSON.stringify(keys)}::jsonb) as k(listing text,track text)
        cross join lateral (select * from pokemon_listing_history
          where listing=k.listing and track=k.track order by first_at desc limit 1) h`);
      const changes = batch.merge(rows);
      for (let i = 0; i < changes.length; i += 1000) {
        const data = JSON.stringify(changes.slice(i, i + 1000));
        await tx.execute(sql`
          insert into pokemon_listing_history as h
            (listing,track,first_at,last_at,route,state,merchant,seller,cents,starts_at,ends_at)
          select listing,track,to_timestamp(first/1000.0),to_timestamp(last/1000.0),
            route,state,merchant,seller,cents,to_timestamp(starts/1000.0),to_timestamp(ends/1000.0)
          from jsonb_to_recordset(${data}::jsonb) as r(listing text,track text,first bigint,last bigint,
            route text,state text,merchant text,seller text,cents int,starts bigint,ends bigint)
          on conflict(listing,track,first_at) do update set last_at=excluded.last_at
          where h.last_at < excluded.last_at`);
      }
    }
    if (batch.checks.size) {
      await tx.execute(sql`
        insert into pokemon_route_checks as c(source,first_at,last_at)
        select source,to_timestamp(first/1000.0),to_timestamp(last/1000.0)
        from jsonb_to_recordset(${JSON.stringify([...batch.checks.values()])}::jsonb)
          as r(source text,first bigint,last bigint)
        on conflict(source) do update set first_at=least(c.first_at,excluded.first_at),
          last_at=greatest(c.last_at,excluded.last_at)`);
    }
  });
}

export async function offsets() {
  const { rows } = await db().execute<{ segment: string; bytes: string }>(
    sql`select segment,bytes from pokemon_archive_offsets`,
  );
  return new Map(rows.map((r) => [r.segment, Number(r.bytes)]));
}

// Each flush is an independent gzip member. Snapshot the size before reading;
// a partial member throws and leaves its old cursor intact for the next pass.
export async function readSegments(root: string, cursors: Map<string, number>, save = writeOffers) {
  const dir = join(root, "poll-archive");
  const owner = await lstat(dir);
  if (!owner.isDirectory() || owner.uid !== process.getuid?.() || owner.mode & 0o077)
    throw new Error("Unsafe archive directory");
  const names = (await readdir(dir)).filter((n) => filePattern.test(n)).sort();
  for (const segment of names) {
    const path = join(dir, segment);
    const start = cursors.get(segment) ?? 0;
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size <= start) continue;
    const fd = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const s = await fd.stat();
      if (!s.isFile() || s.nlink !== 1 || s.uid !== owner.uid || s.mode & 0o077 || s.size > 8 * 1024 ** 2)
        throw new Error("Unsafe poll archive segment");
      if (s.size <= start) continue;
      const batch = new OfferBatch();
      const stream = fd.createReadStream({ start, end: s.size - 1, autoClose: false });
      const unpack = createGunzip();
      unpack.setEncoding("utf8");
      await pipeline(stream, unpack, async (lines) => {
        let tail = "";
        for await (const chunk of lines) {
          const parts = (tail + chunk).split("\n");
          tail = parts.pop()!;
          if (tail.length > 1048576) throw new Error("Bad archive line");
          for (const line of parts) if (line) batch.record(JSON.parse(line));
        }
        if (tail) throw new Error("Partial archive line");
      });
      await save(batch, { segment, start, end: s.size });
      cursors.set(segment, s.size);
    } finally {
      await fd.close();
    }
  }
}

export function historyReader(root = process.env.POKEMON_METRICS_DIR) {
  let cursors: Map<string, number> | undefined;
  return async () => {
    if (!root) return;
    try {
      cursors ??= await offsets();
      await readSegments(root, cursors);
    } catch (error) {
      cursors = undefined;
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  };
}

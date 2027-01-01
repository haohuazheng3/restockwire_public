import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import type { Seller } from "../src/lib/gpu/catalog";
import type { Offer } from "../src/lib/gpu/listings";
import {
  asusEndpoint,
  asusItems,
  asusQuery,
  asusStore,
  provider,
  sameItem,
  zotacPage,
  zotacStore,
  zotacTiles,
  type ProductRow,
  type Reading,
} from "../src/lib/gpu/signals";

export type RequestGroup = { key: string; shop: Seller; goods: Offer[]; founders?: boolean };
export type Result = {
  readings: Reading[];
  ok: boolean;
  blocked: boolean;
  status: number;
  delay: number;
  credits: number;
  /** Oldest provider row in the answer, in ms before the answer arrived. Zero for the stores read directly. */
  lag: number;
};
export const direct = (shop: Seller) => shop === "asus-store" || shop === "zotac-store";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export class Archive {
  readonly db: DatabaseSync;
  constructor(readonly path: string) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(path, "cards.sqlite"));
    this.db.exec(`pragma journal_mode=wal;pragma synchronous=normal;pragma busy_timeout=1000;pragma cache_size=-1200;
   create table if not exists observations (start integer,duration integer,lane text,status integer,confirmed integer,credits real,evidence text,body text,readings text);
   create index if not exists gpu_time on observations(start);
   create table if not exists evidence(key text primary key,at integer,doc blob);
  `);
  }
  stopped(s: Seller) {
    return existsSync(join(this.path, s + ".stop"));
  }
  stop(s: Seller, code: number) {
    writeFileSync(join(this.path, s + ".stop"), JSON.stringify({ at: new Date().toISOString(), status: code }), {
      mode: 0o600,
    });
  }
  write(lane: string, started: number, result: Result, confirm: boolean, raw: string, normalized: unknown) {
    const at = Date.now();
    const data = JSON.stringify(normalized),
      key = hash(data);
    const known = this.db.prepare("update evidence set at=? where key=?").run(at, key);
    if (!known.changes) this.db.prepare("insert into evidence values(?,?,?)").run(key, at, gzipSync(data));
    // Only readings that say something are kept per row: 300 listings a round would bloat the journal.
    this.db
      .prepare("insert into observations values(?,?,?,?,?,?,?,?,?)")
      .run(
        started,
        at - started,
        lane,
        result.status,
        Number(confirm),
        result.credits,
        key,
        hash(raw),
        JSON.stringify(result.readings.map((r) => [r.key, r.route, r.state, r.price])),
      );
  }
  prune(now: number) {
    const cutoff = now - 21 * 86400_000;
    this.db.prepare("delete from observations where start<?").run(cutoff);
    this.db.prepare("delete from evidence where at<?").run(cutoff);
  }
}
/** A plain request, the way a browser without cookies would ask. A challenge or a refusal stops the lane. */
async function request(url: string, signal: AbortSignal, body?: string) {
  try {
    const res = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json", Accept: "application/json" } : undefined,
      body,
      redirect: "follow",
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    });
    const text = await res.text();
    return { code: res.status, body: text.length > 4000000 ? "" : text };
  } catch {
    return { code: 0, body: "" };
  }
}
function rowFor(rows: ProductRow[], o: Offer) {
  const found = rows.filter((r) => sameItem(o, r?.id));
  return found.length === 1 ? found[0] : undefined;
}
export function decodeRows(g: RequestGroup, rows: ProductRow[], start: number, at: number): Reading[] {
  return g.goods.flatMap((o) => {
    const row = rowFor(rows, o);
    const out = [provider(o, row, start, at)];
    if (o.paths.includes("queue")) out.push(provider(o, row, start, at, "queue"));
    return out;
  });
}
export function payload(g: RequestGroup) {
  return {
    platform: g.shop === "best-buy" ? "bestbuy" : g.shop,
    marketplace: "us",
    ids: g.goods.map((o) => o.sku),
    ...(g.shop === "amazon" ? { tier: "lite" } : {}),
    ...(g.shop === "best-buy" ? { tier: "full", include: ["sellerName"] } : {}),
  };
}
export const blocked = (code: number, body: string) =>
  [401, 403, 429, 541].includes(code) ||
  /<title[^>]*>[^<]*(captcha|robot|are you human|access denied|verify you|just a moment|hold on|attention required|challenge|blocked)/i.test(
    body,
  ) ||
  (body.length < 53000 && /captcha-delivery|g-recaptcha|px-captcha|challenge-platform|robot check/i.test(body));

export async function fetchReadings(
  g: RequestGroup,
  api: string,
  archive: Archive,
  signal: AbortSignal,
  confirm = false,
): Promise<Result> {
  const start = Date.now();
  let delay = 0,
    credits = 0,
    status = 0,
    raw = "",
    guard = false,
    lag = 0,
    readings: Reading[] = [],
    evidence: unknown = null;
  try {
    if (g.shop === "asus-store") {
      const res = await request(asusEndpoint, signal, asusQuery(g.goods));
      status = res.code;
      raw = res.body;
      guard = blocked(status, raw);
      if (status === 200 && !guard) {
        readings = asusStore(g.goods, raw, Date.now());
        // Only public, stock-specific evidence. Never headers, cookies or personalized markup.
        evidence = (asusItems(raw) ?? []).map((i) => [
          i.sku,
          i.stock_status,
          i.price_range?.minimum_price?.final_price?.value,
          String(i.name ?? "").slice(0, 90),
        ]);
      }
    } else if (g.shop === "zotac-store") {
      const res = await request(zotacPage, signal);
      status = res.code;
      raw = res.body;
      guard = blocked(status, raw);
      if (status === 200 && !guard) {
        readings = zotacStore(g.goods, raw, Date.now());
        evidence = zotacTiles(raw).map((t) => [t.id, t.cart, t.out, t.price, t.name.slice(0, 90)]);
      }
    } else if (api) {
      const response = await fetch("https://api.scrapelyserp.com/v1/products", {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + api },
        body: JSON.stringify(payload(g)),
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      });
      status = response.status;
      const retry = response.headers.get("retry-after");
      delay = retry
        ? /^\d+$/.test(retry)
          ? Number(retry) * 1000
          : Math.max(0, Date.parse(retry) - Date.now()) || 0
        : 0;
      if (!response.ok) await response.body?.cancel();
      else {
        raw = await response.text();
        const data = JSON.parse(raw),
          rows: ProductRow[] = Array.isArray(data.results) ? data.results : [];
        credits = Number(data.credits) || 0;
        const ages = rows.map((r) => Date.now() - Date.parse(r.fetchedAt ?? "")).filter(Number.isFinite);
        lag = ages.length ? Math.max(...ages) : 0;
        if (data.marketplace === "us" && data.platform === payload(g).platform)
          readings = decodeRows(g, rows, start, Date.now());
        evidence = rows.map(
          ({ id, status, asin, url, title, availability, price, seller, buybox, bestbuy, walmart, newegg }) => ({
            id,
            status,
            asin,
            url,
            title: typeof title === "string" ? title.slice(0, 160) : title,
            availability,
            price,
            seller,
            buybox,
            bestbuy,
            walmart,
            newegg,
          }),
        );
      }
    }
  } catch {
    readings = [];
  }
  if (!readings.length) readings = decodeRows(g, [], start, Date.now());
  const result = {
    readings,
    ok: readings.some((r) => r.state !== "unknown"),
    blocked: guard,
    status,
    delay,
    credits,
    lag,
  };
  if (guard) archive.stop(g.shop, status);
  archive.write(g.key, start, result, confirm, raw, evidence);
  return result;
}

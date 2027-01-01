import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { type Offer, type Seller, amazonBackupSeconds, placeKey } from "../src/lib/ps5/catalog";
import { placeByKey } from "../src/lib/ps5/places";
import {
  directURL,
  playstation,
  gameStop,
  provider,
  type ProductRow,
  reading,
  type Reading,
} from "../src/lib/ps5/signals";
import { amazonBackup } from "./amazonBackup";

export type RequestGroup = {
  key: string;
  shop: Seller;
  goods: Offer[];
  zip?: string;
  store?: string;
  localOnly?: boolean;
};
export type Result = {
  readings: Reading[];
  ok: boolean;
  blocked: boolean;
  status: number;
  delay: number;
  credits: number;
};
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export class Archive {
  readonly db: DatabaseSync;
  constructor(readonly path: string) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(path, "console.sqlite"));
    this.db.exec(`pragma journal_mode=wal;pragma synchronous=normal;pragma busy_timeout=1000;pragma cache_size=-1200;
   create table if not exists observations (start integer,duration integer,lane text,status integer,confirmed integer,credits real,evidence text,body text,readings text);
   create index if not exists ps5_time on observations(start);
   create table if not exists evidence(key text primary key,at integer,doc blob);
   create table if not exists kv(name text primary key,value integer);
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
  cursor() {
    return Number(this.db.prepare("select value from kv where name='cursor'").get()?.value || 0);
  }
  move(n: number) {
    this.db.prepare("insert or replace into kv values('cursor',?)").run(n);
  }
  write(lane: string, started: number, result: Result, confirm: boolean, raw: string, normalized: unknown) {
    const at = Date.now();
    const data = JSON.stringify(normalized),
      key = hash(data);
    const known = this.db.prepare("update evidence set at=? where key=?").run(at, key);
    if (!known.changes) this.db.prepare("insert into evidence values(?,?,?)").run(key, at, gzipSync(data));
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
        JSON.stringify(result.readings),
      );
  }
  prune(now: number) {
    const cutoff = now - 35 * 86400_000;
    this.db.prepare("delete from observations where start<?").run(cutoff);
    this.db.prepare("delete from evidence where at<?").run(cutoff);
  }
}
function requestURL(url: string, signal: AbortSignal) {
  return new Promise<{ body: string; code: number }>((resolve) => {
    execFile(
      "curl",
      ["-sS", "--compressed", "--max-time", "15", "--max-filesize", "4000000", "-w", "\n%{http_code}", url],
      { encoding: "utf8", maxBuffer: 4100000, timeout: 17_000, signal },
      (err, out) => {
        const m = typeof out === "string" ? /\n(\d{3})$/.exec(out) : null;
        if (err || !m) return resolve({ code: 0, body: "" });
        resolve({ code: Number(m[1]), body: out.slice(0, m.index) });
      },
    );
  });
}
function rowFor(rows: ProductRow[], o: Offer) {
  const found = rows.filter((r) => r?.id === o.sku);
  return found.length === 1 ? found[0] : undefined;
}
export function decodeRows(g: RequestGroup, rows: ProductRow[], start: number, at: number): Reading[] {
  return g.goods.flatMap((o) => {
    const row = rowFor(rows, o);
    const out = g.localOnly ? [] : [provider(o, row, start, at)];
    if (o.shop === "best-buy") out.push(provider(o, row, start, at, "queue"));
    if (o.shop === "target" && g.zip) {
      const id = String(row?.target?.pickup?.storeId ?? "");
      const p = placeByKey.get(placeKey("target", id));
      // A ZIP request can resolve to a neighboring store. Keep explicit local
      // watches pinned to an exact retailer store ID, including on confirmation.
      if (g.store && g.store !== id) out.push(reading(o, "pickup", at, "unknown", null, null, g.store));
      else if (p?.pickup) out.push(provider(o, row, start, at, "pickup", id));
    }
    return out;
  });
}
function payload(g: RequestGroup) {
  return {
    platform: g.shop === "best-buy" ? "bestbuy" : g.shop,
    marketplace: "us",
    ids: g.goods.map((o) => o.sku),
    ...(g.shop === "amazon" ? { tier: "lite" } : {}),
    ...(g.shop === "best-buy" ? { tier: "full", include: ["sellerName"] } : {}),
    ...(g.zip ? { zip: g.zip } : {}),
  };
}
const blocked = (code: number, body: string) =>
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
    readings: Reading[] = [],
    evidence: unknown = null,
    answered: boolean | undefined;
  const direct = g.shop === "playstation-direct" || g.shop === "gamestop";
  try {
    if (direct) {
      const res = await requestURL(g.shop === "gamestop" ? g.goods[0].url : directURL, signal);
      status = res.code;
      raw = res.body;
      guard = blocked(status, raw);
      if (status === 200 && !guard) {
        const now = Date.now();
        readings = g.shop === "gamestop" ? [gameStop(g.goods[0], raw, now)] : playstation(raw, now);
        // Only public, stock-specific evidence. Never retain headers, cookies,
        // personalized HTML, bearer tokens or arbitrary provider error bodies.
        evidence =
          g.shop === "gamestop"
            ? {
                offers: [...raw.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) =>
                  m[1].slice(0, 24000),
                ),
                flags: [
                  ...raw
                    .replace(/&quot;/g, '"')
                    .matchAll(
                      /"sku":"\d+","available":(?:true|false),"storeAvailability":(?:true|false),"buyable":(?:true|false)/g,
                    ),
                ].map((m) => m[0]),
              }
            : JSON.parse(raw).products.map(
                (p: {
                  code: string;
                  stock: unknown;
                  purchasable: boolean;
                  price: unknown;
                  maxOrderQuantity: number;
                  validProductCode: boolean;
                }) => [p.code, p.validProductCode, p.purchasable, p.maxOrderQuantity, p.stock, p.price],
              );
      }
    } else if (api && g.shop === "amazon" && amazonBackup.ready(start)) {
      // The main vendor answers nothing: the backup source reads each listing and the same rules decode it.
      const asins = g.goods.map((o) => o.sku);
      const rows = (await amazonBackup.rows(asins, signal, 21_000, confirm)) as ProductRow[];
      status = 200;
      raw = JSON.stringify(rows);
      // The backup reads less often, so each reading stands as the baseline for three reads of its own pace.
      const life = 3 * amazonBackup.every(amazonBackupSeconds * 1000);
      readings = decodeRows(g, rows, start, Date.now()).map((r) => ({ ...r, life }));
      evidence = rows;
    } else if (api) {
      if (g.shop === "amazon") answered = false;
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
        if (g.shop === "amazon") answered = rows.some((r) => r?.status === "ok");
        if (data.marketplace === "us" && data.platform === payload(g).platform)
          readings = decodeRows(g, rows, start, Date.now());
        evidence = rows.map(
          ({ id, status, asin, url, title, availability, price, seller, buybox, target, bestbuy, walmart }) => ({
            id,
            status,
            asin,
            url,
            title,
            availability,
            price,
            seller,
            buybox,
            target,
            bestbuy,
            walmart,
          }),
        );
      }
    }
  } catch {
    readings = [];
  }
  // Amazon reads tell the switch whether the main vendor still answers.
  if (answered !== undefined) amazonBackup.main(answered);
  if (!readings.length) readings = decodeRows(g, [], start, Date.now());
  const result = { readings, ok: readings.some((r) => r.state !== "unknown"), blocked: guard, status, delay, credits };
  if (guard) archive.stop(g.shop, status);
  archive.write(g.key, start, result, confirm, raw, evidence);
  return result;
}

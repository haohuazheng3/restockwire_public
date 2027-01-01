import { execFile } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Listing } from "../src/lib/gold/listings";
import { type State, pricesOf, productAnswer, stockOf } from "../src/lib/gold/signals";
import { curlOnline } from "./costcoCurl";
import { isChallenge, onlineRequest } from "./costcoProtocol";

// The two plain requests of the gold board, and the journal of what Costco answered. Nothing here retries, and
// nothing works around a refusal: a 401, 403, 429 or a challenge page is reported as blocked and the loop holds.
export type StockAnswer = { state: State; status: number; ok: boolean; blocked: boolean; retry: number; ms: number };
export type PriceAnswer = { prices: Map<string, number>; status: number; ok: boolean; blocked: boolean; ms: number };

export class Journal {
  readonly db: DatabaseSync;
  constructor(readonly path: string) {
    mkdirSync(path, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(path, "readings.sqlite"));
    this.db.exec(`pragma journal_mode=wal;pragma synchronous=normal;pragma busy_timeout=1000;pragma cache_size=-1200;
   create table if not exists requests(start integer,ms integer,lane text,key text,status integer,error text,state text,price integer);
   create index if not exists gold_requests_time on requests(start);
   create table if not exists answers(key text,lane text,at integer,body text,primary key(key,lane));
   create table if not exists changes(at integer,key text,was text,state text,price integer,body text);
   create table if not exists meta(key text primary key,value text);
  `);
  }
  get(key: string) {
    const row = this.db.prepare("select value from meta where key=?").get(key) as { value: string } | undefined;
    return row?.value;
  }
  set(key: string, value: string) {
    this.db
      .prepare("insert into meta values(?,?) on conflict(key) do update set value=excluded.value")
      .run(key, value);
  }
  log(lane: string, key: string, start: number, ms: number, status: number, error: string | null, state: string | null, price: number | null) {
    this.db.prepare("insert into requests values(?,?,?,?,?,?,?,?)").run(start, ms, lane, key, status, error, state, price);
  }
  /** The latest raw answer per listing and lane: what Costco itself said, kept to compare against. */
  keep(lane: string, key: string, at: number, body: string) {
    this.db
      .prepare("insert into answers values(?,?,?,?) on conflict(key,lane) do update set at=excluded.at,body=excluded.body")
      .run(key, lane, at, body.slice(0, 4000));
  }
  change(at: number, key: string, was: string, state: string, price: number | null, body: string) {
    this.db.prepare("insert into changes values(?,?,?,?,?,?)").run(at, key, was, state, price, body.slice(0, 4000));
  }
  prune(now: number) {
    this.db.prepare("delete from requests where start<?").run(now - 21 * 86400_000);
    this.db.prepare("delete from changes where at<?").run(now - 400 * 86400_000);
  }
}

const clientOk = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id);
/**
 * The client setting of the price lane: a file beside the worker when there is one, else the setting the stock
 * lane uses. Both are public values of Costco's own pages. Neither is logged.
 */
export function priceClient(fallback: string) {
  const dirs = [process.env.CREDENTIALS_DIRECTORY, process.argv[1] && dirname(process.argv[1])];
  for (const dir of dirs) {
    if (!dir) continue;
    try {
      const id = readFileSync(join(dir, "costco-product.client"), "utf8").trim();
      if (clientOk(id)) return { id, from: "file" };
    } catch {
      // Try the next place.
    }
  }
  return { id: fallback, from: "env" };
}

/** One stock answer for one listing, through the same curl call the Costco online lane uses. */
export async function stock(l: Listing, client: string, journal: Journal, signal: AbortSignal): Promise<StockAnswer> {
  const start = Date.now();
  let status = 0,
    body = "",
    retry = 0,
    error: string | null = "network",
    blocked = false,
    ms = 0;
  try {
    const r = await curlOnline(onlineRequest(l.sku, client).url, signal);
    status = r.status;
    body = r.body;
    ms = r.ms ?? Date.now() - start;
    const after = r.headers.get("retry-after");
    retry = after == null ? 0 : /^\d+$/.test(after) ? Number(after) * 1000 : Math.max(0, (Date.parse(after) || 0) - Date.now());
    blocked = [401, 403, 429].includes(status) || isChallenge(r.headers.get("location") || "") || isChallenge(body);
    error = blocked ? "blocked" : r.error ? r.error : status < 200 || status >= 300 ? "HTTP " + status : null;
  } catch {
    ms = Date.now() - start;
  }
  const state: State = error ? "unknown" : stockOf(body, l.sku);
  if (!error && state === "unknown") error = "unexpected answer";
  journal.log("stock", l.key, start, ms, status, error, state, null);
  if (!error) journal.keep("stock", l.key, start + ms, body);
  return { state, status, ok: !error, blocked, retry, ms };
}

const endpoint = "https://ecom-api.costco.com/ebusiness/product/v1/products/graphql";
const quoted = (s: string) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
function split(raw: string) {
  // Header blocks first (an interim response adds one), then the body.
  let rest = raw,
    status = 0;
  while (/^HTTP\/[\d.]+ \d{3}/.test(rest)) {
    const end = rest.search(/\r?\n\r?\n/);
    if (end < 0) break;
    status = Number(/^HTTP\/[\d.]+ (\d{3})/.exec(rest)![1]);
    rest = rest.slice(end).replace(/^\r?\n\r?\n/, "");
  }
  return { status, body: rest };
}
/** Costco's prices for up to fifty item numbers in one request. The request goes to curl on its input, not its arguments. */
export async function prices(skus: string[], client: string, journal: Journal, signal: AbortSignal): Promise<PriceAnswer> {
  const start = Date.now();
  const items = skus.filter((s) => /^[1-9]\d{4,9}$/.test(s)).slice(0, 50);
  if (!items.length || !clientOk(client)) return { prices: new Map(), status: 0, ok: false, blocked: false, ms: 0 };
  const query =
    "query { products(itemNumbers: " +
    JSON.stringify(items) +
    ', clientId: "' +
    client +
    '", locale: "en-us", warehouseNumber: "847") { catalogData { itemNumber published priceData { price } } } }';
  const config = [
    "url = " + quoted(endpoint),
    'request = "POST"',
    'header = "content-type: application/json"',
    "header = " + quoted("client-identifier: " + client),
    'header = "costco.env: ecom"',
    'header = "costco.service: restProduct"',
    'header = "costco.locale: en-US"',
    "data = " + quoted(JSON.stringify({ query })),
    "",
  ].join("\n");
  const raw = await new Promise<string>((resolve) => {
    const child = execFile(
      "/usr/bin/curl",
      ["-q", "-sS", "-i", "--max-time", "20", "-K", "-"],
      { signal, timeout: 24000, encoding: "utf8", maxBuffer: 8 * 1024 * 1024, env: { LC_ALL: "C", NODE_ENV: "production" } },
      (_err, stdout) => resolve(typeof stdout === "string" ? stdout : ""),
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(config);
  });
  const ms = Date.now() - start;
  const { status, body } = split(raw);
  const blocked = [401, 403, 429].includes(status) || (status !== 200 && isChallenge(body));
  const shaped = status === 200 && productAnswer(body);
  const found = shaped ? pricesOf(body) : new Map<string, number>();
  const error = blocked ? "blocked" : !status ? "network" : status !== 200 ? "HTTP " + status : shaped ? null : "unexpected answer";
  journal.log("price", items.length + " items", start, ms, status, error, null, found.size);
  if (!error) {
    const at = start + ms;
    const rows = (JSON.parse(body) as { data: { products: { catalogData: { itemNumber?: unknown }[] } } }).data.products.catalogData;
    for (const row of rows) {
      const sku = String(row?.itemNumber ?? "");
      if (items.includes(sku)) journal.keep("price", "costco:" + sku, at, JSON.stringify(row));
    }
  }
  return { prices: found, status, ok: !error, blocked, ms };
}

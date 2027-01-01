import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PollArchive, type ArchivePoll } from "../poller/pokemonArchive";
import { earlyPoint, OfferBatch } from "../poller/pokemonObservations";

const space = 4 * 1024 ** 3;
const start = Date.parse("2026-12-23T23:59:45.000Z");
const base: ArchivePoll = {
  store: "walmart", source: "scrapely", start, ms: 235, status: 200, saved: true, credits: 0.001,
  items: [{ sku: "15718673510", state: "unavailable", price: 6997 }],
};

describe("private local Pokémon poll history", () => {
  let root: string;
  let dir: string;
  const segments = () => readdirSync(dir).filter(s => s.endsWith(".jsonl.gz")).sort();
  const read = () => segments().flatMap(file => gunzipSync(readFileSync(join(dir, file)))
    .toString().trim().split("\n").map(line => JSON.parse(line)));
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "pokemon-polls-"));
    dir = join(root, "poll-archive");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });
  it("reconstructs every identical check across gzip members, midnight and a restart", () => {
    vi.useFakeTimers();
    const archive = new PollArchive(root, undefined, () => space);
    archive.record(base);
    archive.record({ ...base, start: start + 5000 });
    vi.advanceTimersByTime(10000);
    expect(read()).toHaveLength(2);
    archive.record({ ...base, start: start + 10000 });
    archive.record({ ...base, start: start + 15000 });
    archive.flush();
    expect(segments()).toHaveLength(2);
    const next = new PollArchive(root, undefined, () => space);
    next.record({ ...base, start: start + 20000 });
    next.flush();
    expect(segments()).toHaveLength(3);
    expect(segments()[0]).toMatch(/^polls-2026-12-23-/);
    expect(segments()[1]).toMatch(/^polls-2026-12-24-/);
    expect(read().map(r => r.start)).toEqual([0, 5, 10, 15, 20].map(s => start + 1000 * s));
    expect(read()[0]).toMatchObject(base);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    for (const file of segments()) expect(statSync(join(dir, file)).mode & 0o777).toBe(0o600);
  });

  it("retains price, seller and item evidence without secrets, URLs or unselected subtrees", () => {
    const archive = new PollArchive(root, undefined, () => space);
    const vendor = {
      id: "15718673510", status: "ok", fetchedAt: new Date(start).toISOString(),
      url: "https://www.walmart.com/ip/15718673510?token=private", title: "Pokémon Scarlet & Violet Destined Rivals Elite Trainer Box",
      availability: { inStock: true, message: "Bearer private" },
      price: { amount: 69.97, currency: "USD", raw: "private" }, seller: { name: "Walmart.com", email: "private" },
      walmart: { usItemId: 15718673510, thirdPartySeller: false, onlineAvailable: true, isDE: true, cookie: "private" },
      headers: { Authorization: "private" }, body: "private",
    };
    archive.record({ ...base, body: "private", items: [
      { sku: vendor.id, state: "unverified", vendor },
      { sku: "19986002628", state: "unknown", error: "missing" },
    ] });
    archive.record({ ...base, start: start + 5000, saved: false, status: 429, error: "HTTP 429",
      items: [{ sku: vendor.id, state: "unknown", error: "https://private" }] });
    archive.flush();
    const rows = read();
    expect(JSON.stringify(rows)).not.toContain("private");
    expect(rows[0].items[0]).toMatchObject({ state: "unverified", price: null, vendor: {
      id: vendor.id, urlSku: vendor.id, title: vendor.title, fetchedAt: start, amount: 69.97, currency: "USD", seller: "Walmart.com",
      walmart: { isDE: true, onlineAvailable: true, thirdPartySeller: false },
    } });
    expect(rows[0].items[1]).toMatchObject({ error: "missing" });
    expect(rows[1]).toMatchObject({ status: 429, error: "HTTP 429", saved: false, items: [{ error: "other" }] });
  });

  it("never infers a verified direct quote when replaying a legacy Amazon price", () => {
    const archive = new PollArchive(root, undefined, () => space);
    const quote = { sku: "B0H78BB9TY", state: "candidate", price: 4437 };
    const p = { ...base, store: "amazon", source: "amazon-offers", saved: false } as const;
    archive.record({ ...p, items: [quote] });
    archive.record({ ...p, items: [{ ...quote, verifiedDirect: true }] });
    archive.flush();
    const [old, verified] = read();
    expect(old.items[0]).not.toHaveProperty("verifiedDirect");
    expect(verified.items[0]).toMatchObject({ verifiedDirect: true, price: 4437, state: "candidate" });
  });

  it("flushes bounded blocks during a burst and retains the final partial block on shutdown", () => {
    const archive = new PollArchive(root, undefined, () => space);
    for (let i = 0; i < 1000; i++) archive.record({ ...base, start: start + i });
    const count = read().length;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(1000);
    archive.flush();
    expect(read().map(r => r.start)).toEqual(Array.from({ length: 1000 }, (_, i) => start + i));
  });

  it("retains bounded direct evidence and the observed warehouse, not fulfillment from a different program", () => {
    const archive = new PollArchive(root, undefined, () => space);
    const costco: ArchivePoll = { store: "costco", source: "costco-online", start, ms: 150, status: 200,
      warehouse: "847", items: [{ sku: "2007495", state: "invalid", confirm: true }] };
    archive.record({ ...costco, body: '{"itemNumber":"2007495","isAvailable":false,"errorParam":{"Reason":"No Data Found"}}' });
    archive.record({ ...costco, source: "costco-warehouse", warehouse: "1", retest: true,
      items: [{ sku: "2007495", state: "unavailable", detail: "NOSTOCK" }],
      body: JSON.stringify([{ itemNumber: "2007495", programTypes: {
        inWarehouse: { fulfillmentCenter: "1-wh", availability: "NOSTOCK" },
        siteControlledInventory: { availability: "INSTOCK", raw: "private" },
      } }]) });
    archive.record({ ...costco, source: "costco-queue", items: [], body: 'const config={"integrations":[{"value":"private"}]}' });
    archive.record({ ...costco, source: "costco-online", body: "<unexpected>private</unexpected>" });
    archive.record({ store: "amazon", source: "amazon-invitation", start, ms: 200, items: [{ sku: "B0H78BB9TY", state: "unknown" }],
      body: '<span id="productTitle">private</span>' });
    archive.flush();
    const rows = read();
    expect(JSON.stringify(rows)).not.toContain("private");
    expect(rows[0].evidence).toMatchObject({ reason: "No Data Found", isAvailable: false });
    expect(rows[1]).toMatchObject({ warehouse: "1", retest: true, evidence: { rows: [{ availability: "NOSTOCK", fulfillmentCenter: "1-wh" }] } });
    expect(rows[2].evidence.integrations).toBe(1);
    expect(rows[3].evidence.invalid).toBe(true);
    expect(rows[4].evidence.titlePresent).toBe(true);
    for (const row of rows) expect(row.evidence.hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("skips discontinued Pokémon sellers on restart and continues reading the next live record", () => {
    const history = new OfferBatch();
    const now = start + 10_000;
    const old = { v: 1, store: "gamestop", source: "gamestop", start, ms: 15, status: 200, saved: true,
      items: [{ sku: "437099", state: "available", publicSample: true, price: 11999 }] };
    history.record(old, now);
    expect(earlyPoint("gamestop-437099", start, "available", 11999)).toBeUndefined();
    expect(history.runs.size).toBe(0);
    expect(history.checks.size).toBe(0);
    history.record({ ...old, store: "costco", source: "costco-online",
      items: [{ sku: "2007495", state: "unavailable", publicSample: true }],
      evidence: { itemNumber: "2007495", isAvailable: false } }, now);
    expect(history.merge()).toMatchObject([{ listing: "costco-2007495", state: "unavailable" }]);
  });

  it("prunes only old owned segments, logs pressure and resumes without overwriting the usage log", () => {
    const prune = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    const usage = join(root, "reads-2026-12-23.jsonl");
    writeFileSync(usage, "usage stays");
    mkdirSync(dir, { mode: 0o700 });
    const old = "polls-2026-12-20-1797854400000-1.jsonl.gz";
    writeFileSync(join(dir, old), Buffer.alloc(64000));
    writeFileSync(join(dir, "other.log"), "unrelated");
    let free = space;
    const archive = new PollArchive(root, 65536, () => free);
    archive.record(base);
    archive.flush();
    expect(prune).toHaveBeenCalled();
    expect(segments()).not.toContain(old);
    free = 2 * 1024 ** 3;
    archive.record(base);
    expect(() => archive.flush()).not.toThrow();
    expect(warnings).toHaveBeenCalledWith(expect.stringContaining("skipped"), 1);
    expect(read()).toHaveLength(1);
    free = space;
    archive.record(base);
    archive.flush();
    expect(warnings).toHaveBeenCalledWith(expect.stringContaining("resumed"), 1);
    expect(read()).toHaveLength(2);
    expect(readFileSync(usage, "utf8")).toBe("usage stays");
    expect(readFileSync(join(dir, "other.log"), "utf8")).toBe("unrelated");
  });

  it.each(["symlink", "world-readable"])("refuses a %s archive directory without failing collection", (kind) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    if (kind === "symlink") symlinkSync(root, dir);
    else { mkdirSync(dir); chmodSync(dir, 0o755); }
    const archive = new PollArchive(root, undefined, () => space);
    archive.record(base);
    expect(() => archive.flush()).not.toThrow();
    expect(segments()).toEqual([]);
  });
});

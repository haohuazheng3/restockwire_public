import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  statfsSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import type { Retailer } from "../src/lib/pokemon/catalog";
import type { RetailEvent } from "../src/lib/pokemon/events";
import type { VendorRow } from "../src/lib/pokemon/signals";
import { parseDirectory, parseQueue } from "./costcoProtocol";

export type ArchiveItem = {
  sku: string;
  state: string;
  // Set per SKU, never per request. One batch can contain private and public reads.
  publicSample?: boolean;
  price?: number | null; // Observed US cents. Not necessarily a confirmed, buyable offer.
  error?: string | null;
  vendor?: VendorRow;
  featured?: VendorRow;
  offerCount?: number;
  detail?: string;
  event?: RetailEvent;
  control?: boolean;
  confirm?: boolean;
  verifiedDirect?: boolean; // Verified Amazon seller and price, independent of buyability.
};
export type ArchivePoll = {
  store: Retailer;
  source:
    | "scrapely"
    | "serpent"
    | "amazon-invitation"
    | "amazon-offers"
    | "amazon-offer-check"
    | "walmart-drawing"
    | "walmart-queue"
    | "costco-online"
    | "costco-warehouse"
    | "costco-queue"
    | "costco-directory";
  start: number;
  ms: number;
  status?: number;
  error?: string | null;
  saved?: boolean;
  retest?: boolean;
  credits?: number;
  warehouse?: string;
  items: readonly ArchiveItem[];
  body?: string;
};

// Select individual public product fields. Never serialize a provider object,
// arbitrary errors, URL queries, response headers, cookies or page bodies.
const flag = (x: unknown) => (typeof x === "boolean" ? x : undefined);
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
const sku = (x: unknown) =>
  (typeof x === "string" || Number.isSafeInteger(x)) && /^[A-Z0-9]{1,16}$/.test(String(x)) ? String(x) : undefined;
function label(x: unknown) {
  if (typeof x !== "string" || !x || x.length > 384) return;
  if (
    /[<>@=?\r\n]|:\/\/|[\w-]{32}|\b(?:bearer|token|cookie|password|authorization|api[_ -]?key|secret|sk_live|sk_test)/i.test(
      x,
    )
  )
    return;
  return x;
}
function failure(x: unknown) {
  if (!x) return;
  if (typeof x !== "string" || !label(x)) return "other";
  if (/^(?:(?:HTTP|retailer|vendor) \d{3}|[a-z_]{1,28})$/i.test(x)) return x;
  return /^(?:human verification|unexpected response|missing availability|invalid online probe|online control not available|missing reference warehouse control|incomplete store directory|response too large|(?:invalid |missing |unreadable )?curl (?:unavailable|failed|response|body))$/.test(
    x,
  )
    ? x
    : "other";
}
function vendorFields(v: VendorRow) {
  const w = v.walmart,
    t = v.target,
    b = v.buybox;
  const fetched = typeof v.fetchedAt === "string" ? Date.parse(v.fetchedAt) : NaN;
  const url = typeof v.url === "string" ? URL.parse(v.url) : null;
  return {
    id: sku(v.id),
    status: label(v.status),
    fetchedAt: num(fetched),
    title: label(v.title),
    urlSku: url ? sku(url.pathname.replace(/\/$/, "").split("/").pop()?.replace(/^A-/, "")) : undefined,
    amount: num(v.price?.amount),
    currency: label(v.price?.currency),
    seller: label(v.seller?.name),
    inStock: flag(v.availability?.inStock),
    message: label(v.availability?.message),
    asin: sku(v.asin),
    buybox: b && {
      condition: label(b.condition),
      inStock: flag(b.inStock),
      availabilityType: label(b.availabilityType),
      availabilityMessage: label(b.availabilityMessage),
    },
    target: t && { tcin: sku(t.tcin), shipping: label(t.shipping?.status) },
    walmart: w && {
      usItemId: sku(w.usItemId),
      thirdPartySeller: flag(w.thirdPartySeller),
      condition: label(w.condition),
      onlineAvailable: flag(w.onlineAvailable),
      preOrder: flag(w.preOrder),
      isDE: flag(w.isDE),
      showDrawCTA: flag(w.showDrawCTA),
    },
  };
}

// Direct HTML markers are diagnostics, not the worker's checkout decision.
function evidence({ source, body }: ArchivePoll) {
  if (!body || source === "scrapely") return;
  const hash = createHash("sha256").update(body).digest("hex");
  try {
    if (source === "costco-queue") return { hash, integrations: parseQueue(body).count };
    if (source === "costco-directory") return { hash, warehouses: parseDirectory(body).length };
    if (source === "amazon-invitation")
      return {
        hash,
        titlePresent: body.includes('id="productTitle"'),
        buybox: body.includes('id="buybox"'),
        invitation: body.includes('id="hdp_notRequested_desktop"'),
        request: body.includes('id="hdp-invite-button"'),
      };
    if (body.length > 256 * 1024) return { hash, omitted: true };
    const data = JSON.parse(body);
    if (source === "costco-online")
      return {
        hash,
        itemNumber: sku(data?.itemNumber),
        isAvailable: flag(data?.isAvailable),
        inventoryFlag: label(data?.inventoryFlag),
        reason: label(data?.errorParam?.Reason),
      };
    if (source === "costco-warehouse" && Array.isArray(data))
      return {
        hash,
        rows: data.slice(0, 50).map((row) => {
          const local = row?.programTypes?.inWarehouse;
          return {
            itemNumber: sku(row?.itemNumber),
            fulfillmentCenter: label(local?.fulfillmentCenter),
            availability: label(local?.availability),
            error: !!(row?.error || row?.errors),
          };
        }),
      };
  } catch {
    /* A bad response must still have a timestamp, outcome and fingerprint. */
  }
  return { hash, invalid: true };
}

function encode(p: ArchivePoll) {
  return (
    JSON.stringify({
      v: 1,
      start: p.start,
      ms: num(p.ms),
      store: p.store,
      source: p.source,
      status: num(p.status),
      error: failure(p.error),
      credits: num(p.credits),
      saved: flag(p.saved),
      retest: flag(p.retest),
      warehouse: sku(p.warehouse),
      items: p.items.map((i) => ({
        sku: sku(i.sku),
        state: label(i.state) ?? "unknown",
        publicSample: flag(i.publicSample),
        price: num(i.price) ?? null,
        control: flag(i.control),
        confirm: flag(i.confirm),
        verifiedDirect: flag(i.verifiedDirect),
        detail: label(i.detail),
        error: failure(i.error),
        vendor: i.vendor ? vendorFields(i.vendor) : undefined,
        featured: i.featured ? vendorFields(i.featured) : undefined,
        offerCount: num(i.offerCount),
        event: i.event
          ? {
              kind: i.event.kind, price: num(i.event.price) ?? null, releaseDate: label(i.event.releaseDate),
              startsAt: num(i.event.startsAt), endsAt: num(i.event.endsAt), scheduledOnly: flag(i.event.scheduledOnly),
            }
          : undefined,
      })),
      evidence: evidence(p),
    }) + "\n"
  );
}

const MiB = 1024 * 1024;
const reserve = 3072 * MiB;
const segment = 8 * MiB;
export const filePattern = /^polls-\d{4}-\d\d-\d\d-\d{13}-\d+\.jsonl\.gz$/;
function freeBytes(dir: string) {
  const fs = statfsSync(dir);
  return fs.bavail * fs.bsize;
}

// One writer (the worker's advisory lock). Independent gzip members can be
// decoded with gzip -dc. Each line is a whole request, even on identical reads.
// Never resume an old worker's segment after an unclean exit.
export class PollArchive {
  private buffer = "";
  private bytes = 0;
  private day = "";
  private active = "";
  private timer?: NodeJS.Timeout;
  private dropped = 0;
  private pending = 0;
  private lastWarning = -Infinity;
  constructor(
    private readonly root: string,
    private readonly limit = 1_000_000_000,
    private readonly available = freeBytes,
  ) {}

  private warn(count: number) {
    this.dropped += count;
    if (Date.now() - this.lastWarning < 60000) return;
    this.lastWarning = Date.now();
    console.warn("pokemon archive write skipped, requests lost", this.dropped);
  }

  record(p: ArchivePoll) {
    try {
      const day = new Date(p.start).toISOString().slice(0, 10);
      const line = encode(p);
      const bytes = Buffer.byteLength(line);
      if (this.day !== day || this.bytes + bytes > 65536) this.flush();
      if (this.day !== day) this.active = "";
      this.day = day;
      this.buffer += line;
      this.bytes += bytes;
      this.pending++;
      if (this.bytes >= 65536) this.flush();
      else this.timer ??= setTimeout(() => this.flush(), 10000).unref();
    } catch {
      this.warn(1);
    }
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.pending) return;
    try {
      const data = gzipSync(this.buffer, { level: 5 });
      this.write(data);
      if (this.dropped) console.warn("pokemon archive resumed, requests lost", this.dropped);
      this.dropped = 0;
    } catch {
      this.active = "";
      this.warn(this.pending);
    } finally {
      this.buffer = "";
      this.bytes = this.pending = 0;
    }
  }

  private write(data: Buffer) {
    const dir = join(this.root, "poll-archive");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const owner = lstatSync(dir);
    if (!owner.isDirectory() || owner.uid !== process.getuid?.() || owner.mode & 0o077) throw new Error("unsafe archive");
    const files = readdirSync(dir)
      .filter((name) => filePattern.test(name))
      .sort()
      .map((name) => ({ name, stat: lstatSync(join(dir, name)) }))
      .filter(({ stat }) => stat.isFile() && stat.uid === owner.uid && stat.nlink === 1);
    const budget = data.length + 4096;
    let used = files.reduce((n, f) => n + Math.max(f.stat.size, f.stat.blocks * 512), 0);
    // Do not erase the entire journal if another process has filled the disk
    // so far that even removing every owned segment would not make room.
    if (budget > this.limit || this.available(dir) + used < reserve + budget) throw new Error("archive paused");
    let removed = 0;
    for (const file of files) {
      if (used + budget <= this.limit && this.available(dir) >= reserve + budget) break;
      unlinkSync(join(dir, file.name));
      used -= Math.max(file.stat.size, file.stat.blocks * 512);
      removed++;
      if (this.active === file.name) this.active = "";
    }
    if (removed)
      console.log("pokemon archive pruned", removed, "segments, oldest removed", files[0].name, "retained bytes", used);
    if (used + budget > this.limit || this.available(dir) < reserve + budget) throw new Error("archive full");
    const prev = files.find((f) => f.name === this.active);
    const append = prev && prev.stat.size + data.length <= segment;
    if (!append) {
      const prefix = "polls-" + this.day + "-" + Date.now() + "-";
      let part = 0;
      do {
        this.active = prefix + String(++part).padStart(6, "0") + ".jsonl.gz";
      } while (files.some((f) => f.name === this.active));
    }
    const fd = openSync(
      join(dir, this.active),
      constants.O_WRONLY | constants.O_NOFOLLOW | (append ? constants.O_APPEND : constants.O_CREAT | constants.O_EXCL),
      0o600,
    );
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== owner.uid || stat.mode & 0o077)
        throw new Error("unsafe segment");
      try {
        writeFileSync(fd, data);
      } catch (error) {
        ftruncateSync(fd, stat.size);
        throw error;
      }
    } finally {
      closeSync(fd);
    }
  }
}

const archive = process.env.POKEMON_METRICS_DIR ? new PollArchive(process.env.POKEMON_METRICS_DIR) : undefined;
export function archivePoll(poll: ArchivePoll) {
  archive?.record(poll);
}
export function flushArchive() {
  archive?.flush();
}

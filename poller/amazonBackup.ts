import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  amazonOffer,
  backupRow,
  needsOfferCheck,
  offersOf,
  productOf,
  stretch,
  VendorSwitch,
  withOfferCheck,
  type BackupRow,
  type OfferCheck,
} from "../src/lib/backup/amazon";

const host = "https://apiserpent.com";
const mainVendor = "https://api.scrapelyserp.com/v1/products";

// The key sits in a file beside the worker (or in the service's credentials), never in the code.
function readKey() {
  const direct = process.env.RW_SERPENT_KEY?.trim();
  if (direct) return direct;
  const dirs = [process.env.CREDENTIALS_DIRECTORY, process.argv[1] && dirname(process.argv[1])];
  for (const dir of dirs) {
    if (!dir) continue;
    try {
      const key = readFileSync(join(dir, "serpent.key"), "utf8").trim();
      if (key) return key;
    } catch {
      // Try the next place.
    }
  }
}

// One instance for the whole worker: the Pokémon and PS5 Amazon lanes share
// the switch, the daily allowance and the pauses the backup asks for.
class AmazonBackup {
  private secret: string | undefined;
  private secretAt = -Infinity;
  private readonly gate = new VendorSwitch();
  private readonly need = new Map<string, number>();
  private readonly lines = new Set<string>();
  private pausedUntil = 0;
  private pauseLogged = "";
  private perDay = 10_000;
  private limitAt = -Infinity;
  private shaped = false;
  private offerShaped = false;
  private tested: ReturnType<typeof setInterval> | undefined;
  private readonly sampled = new Set<string>();
  private calls = 0;
  private failed = 0;
  private ms = 0;
  private statAt = Date.now();

  // Read again every ten minutes, so a replaced key file needs no restart.
  private get key() {
    if (Date.now() - this.secretAt > 600_000) {
      this.secretAt = Date.now();
      this.secret = readKey();
    }
    return this.secret;
  }

  get on() {
    return this.gate.on && !!this.key;
  }

  ready(now: number) {
    return this.on && this.pausedUntil <= now;
  }

  /** A lane states its own pace once: listings and the time between two reads of one listing. */
  plan(lane: string, listings: number, ms: number) {
    this.need.set(lane, (listings * 86_400_000) / ms);
  }

  /** The time between two reads of one listing, stretched when the daily allowance is too small. */
  every(ms: number) {
    if (Date.now() - this.limitAt > 3_600_000) void this.limits();
    let perDay = 0;
    for (const n of this.need.values()) perDay += n;
    return Math.round(ms * stretch(perDay, this.perDay));
  }

  /** The result of a regular Amazon batch on the main vendor. */
  main(ok: boolean, now = Date.now()) {
    if (!this.key || !this.gate.main(ok, now)) return;
    console.warn("amazon backup on");
    this.statAt = now;
    void this.limits();
  }

  /** While the backup answers, ask the main vendor for a few listings. Nothing is stored. */
  async probe(api: string, asins: string[], signal: AbortSignal) {
    if (!this.gate.on || !asins.length) return;
    let ok = false;
    try {
      const r = await fetch(mainVendor, {
        method: "POST",
        redirect: "error",
        headers: { Authorization: "Bearer " + api, "Content-Type": "application/json" },
        body: JSON.stringify({ platform: "amazon", marketplace: "us", ids: asins, tier: "lite" }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]),
      });
      if (r.ok) {
        const data = (await r.json()) as { results?: { status?: string }[] };
        ok = Array.isArray(data.results) && data.results.some((row) => row?.status === "ok");
      } else await r.body?.cancel();
    } catch {
      ok = false;
    }
    if (this.gate.probe(ok)) {
      this.stats(true);
      console.warn("amazon backup off");
    } else this.stats(false);
  }

  /** `second` is the look that repeats a first-party offer just seen: it asks for the offers at the same time. */
  async rows(asins: string[], signal: AbortSignal, timeoutMs: number, second = false): Promise<BackupRow[]> {
    return Promise.all(asins.map((asin) => this.one(asin, signal, timeoutMs, second)));
  }

  /**
   * Once a day, and at each start, one product read and one offers read of a listing with several sellers.
   * A replaced key or a changed answer shows in the journal before the backup is needed.
   */
  selfTest(asin: string, signal: AbortSignal) {
    if (this.tested) return;
    const run = async () => {
      if (signal.aborted || !this.key) return;
      const begin = Date.now();
      const row = await this.one(asin, signal, 25_000, false, true);
      const check = await this.offers(asin, signal, true);
      console.warn("amazon backup selftest", "product", row.status, "offers", check.state, "ms", Date.now() - begin);
    };
    this.tested = setInterval(() => void run(), 86_400_000);
    this.tested.unref();
    void run();
  }

  // Every seller's offers for one product. The answer is reduced to what it says about Amazon's own offer.
  private async offers(asin: string, signal: AbortSignal, show = false): Promise<OfferCheck> {
    const key = this.key;
    const begin = Date.now();
    if (!key || this.pausedUntil > begin) return { state: "unread" };
    this.calls++;
    try {
      const r = await fetch(host + "/api/amazon/offers?domain=amazon.com&asin=" + encodeURIComponent(asin), {
        redirect: "error",
        headers: { "X-API-Key": key, Accept: "application/json" },
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      });
      if ([401, 402, 429].includes(r.status)) this.pause(r.status, r.headers.get("retry-after"));
      let body: unknown = null;
      if (r.status === 200) body = await r.json().catch(() => null);
      else await r.body?.cancel();
      this.ms += Date.now() - begin;
      const check = amazonOffer(asin, r.status, body);
      if (check.state === "unread") this.failed++;
      // Field names only, once after each start (and at each self-test): enough to notice a changed answer.
      if ((show || !this.offerShaped) && body && typeof body === "object") {
        this.offerShaped = true;
        const inner = (body as { data?: unknown }).data;
        const list = offersOf(body) ?? [];
        console.warn(
          "amazon backup offers shape",
          r.status,
          Object.keys(body).slice(0, 10).join(","),
          "|",
          inner && typeof inner === "object" && !Array.isArray(inner) ? Object.keys(inner).slice(0, 14).join(",") : "",
          "|",
          Object.keys(list[0] ?? {})
            .slice(0, 24)
            .join(","),
          "| offers",
          list.length,
          "amazon",
          list.filter((o) => o.sold_by_amazon === true).length,
          "priced",
          list.filter((o) => typeof o.price === "number").length,
          "quantity",
          list.filter((o) => typeof o.max_quantity === "number").length,
        );
      } else if (show) console.warn("amazon backup offers shape", r.status, "no body");
      return check;
    } catch {
      this.failed++;
      this.ms += Date.now() - begin;
      return { state: "unread" };
    }
  }

  // Counts only: how many reads the backup made, how many gave nothing, and the usual wait.
  private stats(force: boolean) {
    const now = Date.now();
    if (!this.calls || (!force && now - this.statAt < 3_600_000)) return;
    console.warn("amazon backup reads", this.calls, "empty", this.failed, "avg ms", Math.round(this.ms / this.calls));
    this.calls = this.failed = this.ms = 0;
    this.statAt = now;
  }

  // For a few different availability lines after each start, the offer fields of the answer: field names,
  // short values, and for a seller only whether it is Amazon. Enough to notice a changed answer.
  private sample(p: Record<string, unknown> | undefined) {
    const line = String(p?.availability).slice(0, 24);
    if (!p || this.sampled.size >= 6 || this.sampled.has(line)) return;
    this.sampled.add(line);
    const offer = /condition|avail|sold|seller|ship|merchant|fulfil|buy|stock|offer|price|currency|coupon|deliver/i;
    const who = /sold|seller|ship|merchant|fulfil/i;
    const parts = Object.entries(p)
      .filter(([k]) => offer.test(k))
      .map(([k, v]) => {
        if (v && typeof v === "object") return k + "{" + Object.keys(v).slice(0, 8).join(",") + "}";
        if (typeof v === "string" && who.test(k))
          return k + "=" + (/amazon|^ATVPDKIKX0DER$/i.test(v) ? v.slice(0, 20) : "<other>");
        return k + "=" + String(v).slice(0, 36);
      });
    console.warn("amazon backup fields", parts.join(" ; "));
  }

  private pause(status: number, retry: string | null) {
    const now = Date.now();
    const wait =
      status === 429 ? (Number(retry) > 0 ? Number(retry) * 1000 : 60_000) : status === 402 ? 900_000 : 1_800_000;
    const tag = status + ":" + Math.floor(now / 3_600_000);
    if (tag !== this.pauseLogged) console.warn("amazon backup paused", status);
    this.pauseLogged = tag;
    this.pausedUntil = Math.max(this.pausedUntil, now + wait);
    // A refused key may have been replaced on disk.
    if (status === 401) this.secretAt = -Infinity;
  }

  private async one(
    asin: string,
    signal: AbortSignal,
    timeoutMs: number,
    second = false,
    quiet = false,
  ): Promise<BackupRow> {
    const none = { id: asin, status: "unavailable" };
    const key = this.key;
    const begin = Date.now();
    if (!key || this.pausedUntil > begin) return none;
    this.calls++;
    // A second look already knows what it is looking for, so both questions go out together.
    const ahead = second ? this.offers(asin, signal) : undefined;
    try {
      const r = await fetch(host + "/api/amazon/product?domain=amazon.com&asin=" + encodeURIComponent(asin), {
        redirect: "error",
        headers: { "X-API-Key": key, Accept: "application/json" },
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      });
      if ([401, 402, 429].includes(r.status)) this.pause(r.status, r.headers.get("retry-after"));
      let body: unknown = null;
      if (r.status === 200) body = await r.json().catch(() => null);
      else await r.body?.cancel();
      const now = Date.now();
      this.ms += now - begin;
      let row = backupRow(asin, r.status, body, now);
      this.sample(productOf(body));
      // Amazon's own offer in stock: the list of all offers has to carry it before it counts.
      if (!quiet && needsOfferCheck(row)) {
        const check = await (ahead ?? this.offers(asin, signal));
        row = withOfferCheck(row, check, Date.now());
        console.warn(
          "amazon backup check",
          asin,
          check.state,
          row.price ? "price" : "no price",
          "ms",
          Date.now() - begin,
        );
      }
      if (row.status === "unavailable") {
        this.failed++;
        // Field names only, once: enough to tell a changed answer shape from an outage.
        if (r.status === 200 && !this.shaped && body && typeof body === "object") {
          this.shaped = true;
          const inner = (body as { data?: unknown }).data;
          console.warn(
            "amazon backup shape",
            Object.keys(body).slice(0, 12).join(","),
            "|",
            Object.keys(inner && typeof inner === "object" ? inner : {})
              .slice(0, 20)
              .join(","),
          );
        }
      } else if (row.status === "ok" && !row.availability) {
        // An availability line the rules do not know: Amazon's own page text, kept short, each line once.
        const p = productOf(body) ?? {};
        const line = (typeof p.availability === "string" ? p.availability : String(p.availability)).slice(0, 80);
        if (this.lines.size < 40 && !this.lines.has(line)) {
          this.lines.add(line);
          console.warn("amazon backup line", JSON.stringify(line), p.price == null ? "no price" : "price");
        }
      }
      return row;
    } catch {
      this.failed++;
      this.ms += Date.now() - begin;
      return none;
    }
  }

  private async limits() {
    const key = this.key;
    if (!key) return;
    this.limitAt = Date.now();
    try {
      const r = await fetch(host + "/api/status", {
        redirect: "error",
        headers: { "X-API-Key": key, Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) return void (await r.body?.cancel());
      const body = (await r.json()) as { data?: { rate_limits?: { per_day?: unknown } } };
      const n = body.data?.rate_limits?.per_day;
      if (typeof n === "number" && n > 0 && n !== this.perDay) {
        this.perDay = n;
        console.warn("amazon backup allowance", n);
      }
    } catch {
      // Keep the last known allowance.
    }
  }
}

export const amazonBackup = new AmazonBackup();

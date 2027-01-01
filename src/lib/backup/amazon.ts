// Backup source for Amazon listings while the main data vendor answers nothing.
// Its product answer is reshaped into the row the main vendor returns, so the
// existing seller, condition, edition and price rules decide what a reading means.

export type BackupRow = {
  id: string;
  status: string;
  asin?: string;
  title?: string;
  url?: string;
  fetchedAt?: string;
  price?: { currency?: string; amount?: number };
  availability?: { inStock?: boolean; message?: string };
  seller?: { name?: string };
  buybox?: {
    inStock?: boolean;
    availabilityType?: string;
    availabilityMessage?: string;
    condition?: string;
    seller?: { name?: string };
  };
  /** The grade of a used or renewed item in the featured spot, as the page names it. */
  featured?: string;
  /** What the list of all offers said about Amazon's own offer. */
  offerCheck?: "confirmed" | "not_offered" | "unread";
};

type Stock = { inStock: boolean; type: string };

// Amazon's availability line as the product page prints it. A line this list
// does not know yields no stock answer: the reading stays unknown.
export function stockLine(line: unknown): Stock | undefined {
  if (typeof line !== "string") return;
  const t = line
    .replace(/[\s_]+/g, " ")
    .trim()
    .toLowerCase();
  if (/^available by invitation\.?$/.test(t)) return { inStock: false, type: "INVITATION" };
  if (
    /^(?:currently unavailable|temporarily out of stock|out of stock|available from these sellers|no featured offers? available)\b/.test(
      t,
    )
  )
    return { inStock: false, type: "OUT_OF_STOCK" };
  if (/^only \d+ left in stock\b/.test(t)) return { inStock: true, type: "IN_STOCK_SCARCE" };
  // An order is taken now and ships later.
  if (/^(?:in stock (?:on|soon)|usually ships (?:within|in))\b/.test(t))
    return { inStock: true, type: "AVAILABLE_DATE" };
  if (/^in stock\.?$/.test(t)) return { inStock: true, type: "IN_STOCK" };
}

// The product record sits under "product", under "data", or at the top level.
export function productOf(body: unknown): Record<string, unknown> | undefined {
  if (!body || typeof body !== "object") return;
  const b = body as Record<string, unknown>;
  const data = b.data && typeof b.data === "object" ? (b.data as Record<string, unknown>) : undefined;
  for (const c of [b.product, data?.product, data, b])
    if (c && typeof c === "object" && "asin" in c) return c as Record<string, unknown>;
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
// Amazon.com's own seller ID on the US marketplace.
const amazonSeller = "ATVPDKIKX0DER";

export function backupRow(asin: string, status: number, body: unknown, at: number): BackupRow {
  if (status === 404) return { id: asin, status: "not_found" };
  const p = status === 200 ? productOf(body) : undefined;
  if (!p || p.asin !== asin) return { id: asin, status: "unavailable" };
  const line = text(p.availability);
  const stock = stockLine(line);
  const name = p.seller_id === amazonSeller ? "Amazon.com" : text(p.sold_by);
  // The answer names a grade only for a used or renewed offer. The featured offer of a new
  // product's page is otherwise a new item, and the seller rule still decides whose it is.
  const grade = text(p.condition) ?? text(p.condition_text);
  const seller = name ? { name } : undefined;
  const base = {
    id: asin,
    asin,
    status: "ok",
    title: text(p.title),
    url: "https://www.amazon.com/dp/" + asin,
    fetchedAt: new Date(at).toISOString(),
  };
  // A used or renewed item takes the featured spot only when no new offer holds it. For a new
  // product that is the same answer as no featured offer, which is how the main vendor reports it.
  if (grade && !/^(?:buy\s+)?new\b/i.test(grade)) {
    const message = "No featured new offer";
    return {
      ...base,
      featured: grade.slice(0, 40),
      availability: { inStock: false, message },
      buybox: { inStock: false, availabilityType: "OUT_OF_STOCK", availabilityMessage: message, condition: "NEW" },
    };
  }
  const condition = "NEW";
  return {
    ...base,
    price:
      typeof p.price === "number" && Number.isFinite(p.price) && typeof p.currency === "string"
        ? { currency: p.currency, amount: p.price }
        : undefined,
    availability: stock ? { inStock: stock.inStock, message: line } : undefined,
    seller,
    buybox: stock
      ? { inStock: stock.inStock, availabilityType: stock.type, availabilityMessage: line, condition, seller }
      : undefined,
  };
}

// The backup has no purchase check of its own. Its list of every seller's offers stands in for it:
// an offer there that is sold by Amazon.com, new, priced, and has a quantity to choose is one the
// page takes an order for. Asked only when the product page shows Amazon's own offer in stock.
export type OfferCheck =
  { state: "confirmed"; price: number; left?: number } | { state: "not_offered" } | { state: "unread" };

export function needsOfferCheck(row: BackupRow) {
  return (
    row.status === "ok" &&
    row.availability?.inStock === true &&
    row.buybox?.condition === "NEW" &&
    row.seller?.name === "Amazon.com"
  );
}

/** The offer rows of an all-offers answer, wherever the answer keeps them. */
export function offersOf(body: unknown): Record<string, unknown>[] | undefined {
  if (!body || typeof body !== "object") return;
  const b = body as Record<string, unknown>;
  if (b.success === false) return;
  const data = b.data && typeof b.data === "object" ? (b.data as Record<string, unknown>) : undefined;
  const list = [data?.offers, b.offers, data?.results, b.data].find((c) => Array.isArray(c)) as unknown[] | undefined;
  return list?.filter((o): o is Record<string, unknown> => !!o && typeof o === "object" && !Array.isArray(o));
}

export function amazonOffer(asin: string, status: number, body: unknown): OfferCheck {
  const list = status === 200 ? offersOf(body) : undefined;
  // The featured offer is always on the list. An empty list is an answer that did not load.
  if (!list?.length) return { state: "unread" };
  const b = body as { asin?: unknown; data?: { asin?: unknown } };
  const named = text(b.data?.asin) ?? text(b.asin);
  if (named && named !== asin) return { state: "unread" };
  for (const o of list) {
    if (o.sold_by_amazon !== true && o.seller_id !== amazonSeller) continue;
    const grade = text(o.condition) ?? text(o.condition_label);
    if (grade && !/^new\b/i.test(grade)) continue;
    if (typeof o.price !== "number" || !Number.isFinite(o.price) || o.price <= 0) continue;
    if (o.currency != null && o.currency !== "USD") continue;
    if (o.max_quantity != null && !(typeof o.max_quantity === "number" && o.max_quantity >= 1)) continue;
    return {
      state: "confirmed",
      price: o.price,
      left: typeof o.max_quantity === "number" ? o.max_quantity : undefined,
    };
  }
  return { state: "not_offered" };
}

/**
 * The product row after the offer check. A confirmed offer carries the price an order is taken at.
 * An offer Amazon does not list is no current offer for either section's rules. An unread list
 * changes nothing: the two looks at the product page still have to agree.
 */
export function withOfferCheck(row: BackupRow, check: OfferCheck, at: number): BackupRow {
  const fetchedAt = new Date(at).toISOString();
  if (check.state === "confirmed")
    return { ...row, fetchedAt, offerCheck: "confirmed", price: { currency: "USD", amount: check.price } };
  if (check.state === "unread") return { ...row, fetchedAt, offerCheck: "unread" };
  return {
    ...row,
    fetchedAt,
    offerCheck: "not_offered",
    buybox: row.buybox && { ...row.buybox, availabilityType: "NOT_OFFERED" },
  };
}

// Decides which source answers for Amazon. The backup starts only after the
// main vendor has answered nothing for a while, and steps back once several
// probes in a row get real answers again.
export class VendorSwitch {
  on = false;
  private since: number | undefined;
  private bad = 0;
  private good = 0;
  constructor(
    private readonly downMs = 180_000,
    private readonly needBad = 3,
    private readonly needGood = 3,
  ) {}

  /** A regular batch on the main vendor. Returns true when the backup starts. */
  main(ok: boolean, now: number) {
    if (this.on) return false;
    if (ok) {
      this.since = undefined;
      this.bad = 0;
      return false;
    }
    this.since ??= now;
    this.bad++;
    if (this.bad < this.needBad || now - this.since < this.downMs) return false;
    this.on = true;
    this.good = 0;
    return true;
  }

  /** A probe of the main vendor while the backup answers. Returns true when the main vendor takes over again. */
  probe(ok: boolean) {
    if (!this.on) return false;
    this.good = ok ? this.good + 1 : 0;
    if (this.good < this.needGood) return false;
    this.on = false;
    this.since = undefined;
    this.bad = 0;
    return true;
  }
}

// The account allows a number of requests a day. When the planned pace needs
// more, every lane slows by the same factor so the allowance lasts the day.
export function stretch(perDay: number, limit: number, share = 0.9) {
  return limit > 0 ? Math.max(1, perDay / (limit * share)) : 1;
}

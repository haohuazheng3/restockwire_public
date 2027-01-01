/**
 * Target answers from the backup vendor. One call reads up to thirty listings;
 * each product carries its online shipping state and its price.
 */
export const perCall = 30;

export type TargetStock = "in" | "out" | "unknown";
export type TargetRow = { tcin: string; stock: TargetStock; status: string; price?: number; soldOut?: boolean };

/** The listings of one read, cut into calls of at most thirty. */
export function calls(tcins: string[]) {
  const out: string[][] = [];
  for (let i = 0; i < tcins.length; i += perCall) out.push(tcins.slice(i, i + perCall));
  return out;
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : undefined);
const text = (v: unknown) => (typeof v === "string" && v ? v : undefined);

/**
 * One product of the answer. Only what the vendor states counts: shipping marked
 * available is in stock, marked unavailable is out, and anything else stays unknown.
 */
export function targetRow(value: unknown): TargetRow | undefined {
  const p = obj(value);
  const tcin = p && (text(p.requested_tcin) ?? text(p.tcin));
  if (!p || !tcin) return;
  const shipping = obj(p.shipping);
  const price = obj(p.pricing)?.price;
  const stock: TargetStock =
    shipping?.is_available === true ? "in" : shipping?.is_available === false ? "out" : "unknown";
  return {
    tcin,
    stock,
    status: text(shipping?.status)?.slice(0, 40) ?? "",
    ...(typeof price === "number" && Number.isFinite(price) && price > 0 ? { price } : {}),
    ...(typeof p.is_sold_out === "boolean" ? { soldOut: p.is_sold_out } : {}),
  };
}

export function targetAnswer(data: unknown) {
  const d = obj(data);
  const products = Array.isArray(d?.products) ? d.products : [];
  const rows = products.map(targetRow).filter((row): row is TargetRow => !!row);
  return { rows, missing: Array.isArray(d?.not_found) ? d.not_found.length : 0 };
}

/** What the vendor says about the account's allowance in its answer headers, when it says anything. */
export function allowance(headers: { forEach(fn: (value: string, name: string) => void): void }) {
  const out: Record<string, string> = {};
  headers.forEach((value, name) => {
    if (/ratelimit|quota|credit|usage|remaining|limit/i.test(name)) out[name.toLowerCase()] = value.slice(0, 40);
  });
  return out;
}

/** How many requests a call took off the allowance, read from the same counter before and after. */
export function spent(before: Record<string, string>, after: Record<string, string>) {
  for (const name of Object.keys(after)) {
    if (!/remaining/.test(name) || !(name in before)) continue;
    const a = Number(before[name]);
    const b = Number(after[name]);
    if (Number.isFinite(a) && Number.isFinite(b) && a >= b) return a - b;
  }
}

/** The keys of an answer, for the journal: they show a changed answer before the backup is needed. */
export function shape(data: unknown) {
  const d = obj(data);
  const first = Array.isArray(d?.products) ? obj(d.products[0]) : undefined;
  const keys = (v: Raw | undefined) => (v ? Object.keys(v).slice(0, 30).join(",") : "-");
  return {
    top: keys(d),
    product: keys(first),
    shipping: keys(obj(first?.shipping)),
    pricing: keys(obj(first?.pricing)),
  };
}

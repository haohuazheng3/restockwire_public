import { parsePrice, priceText, supportsPriceLimit, type PriceCaps } from "./options";
import { priceGuide } from "./prices";

// Only fixed cent amounts are sent to checkout and saved. The shared rule and
// explicit exceptions belong to the draft, even when two amounts happen to match.
export type PriceRule = { percent: number | null; custom: string[]; packs?: 4 | 5 };
export type PriceEdits = Record<string, string>;
export type PriceChange = { rule: PriceRule; edits: PriceEdits };
export const defaultPriceRule: PriceRule = { percent: 50, custom: [] };
// The worker's Amazon follow-up for a listing nobody watches keeps its own
// narrower shortcut. The member default must not widen paid lookups.
export const unwatchedPriceRule: PriceRule = { percent: 10, custom: [] };
export const defaultLimitText = defaultPriceRule.percent + "% above";

export function priceBase(id: string, packs?: 4 | 5) {
  const guide = priceGuide(id);
  if (guide.kind === "msrp") return guide.cents;
  if (guide.kind === "variant" && packs) return packs === 4 ? guide.fourPackMsrp : guide.cents;
}

export function priceAt(base: number, percent: number) {
  return Math.round((base * (100 + percent)) / 100);
}

// Never round a manually entered dollar limit to make it fit the slider.
export function percentAt(base: number, cents: number) {
  const percent = Math.round((cents - base) * 100 / base);
  if (percent >= 0 && percent <= 100 && priceAt(base, percent) === cents) return percent;
}

export function sharedLimit(id: string, rule: PriceRule) {
  const base = priceBase(id, rule.packs);
  if (base && rule.percent !== null) return priceAt(base, rule.percent);
}

// Existing subscriptions and older links have amounts only. Recognize a common
// setting only for an exact majority. Treat other saved limits as exceptions.
export function inferPriceRule(ids: string[], caps: PriceCaps): PriceRule {
  const counts = new Map<number, number>();
  const eligible = ids.filter(supportsPriceLimit);
  for (const id of eligible) {
    const base = priceBase(id);
    const pct = base && caps[id] ? percentAt(base, caps[id]) : undefined;
    if (pct !== undefined) counts.set(pct, (counts.get(pct) ?? 0) + 1);
  }
  const percent = [...counts].find(([, n]) => n > eligible.length / 2)?.[0] ?? null;
  const rule: PriceRule = { percent, custom: [] };
  rule.custom = eligible.filter((id) => caps[id] !== sharedLimit(id, rule));
  return rule;
}

export function encodePriceRule(ids: string[], rule: PriceRule) {
  const flags = ids.map((id) => rule.custom.includes(id) ? 1 : 0).join("");
  return (rule.percent ?? "any") + "." + flags + (rule.packs ? "." + rule.packs : "");
}

export function decodePriceRule(ids: string[], caps: PriceCaps, raw: string): PriceRule | undefined {
  const match = /^(any|0|[1-9]\d?|100)\.([01]+)(?:\.([45]))?$/.exec(raw);
  if (!match || match[2].length !== ids.length || !ids.length) return;
  const rule: PriceRule = {
    percent: match[1] === "any" ? null : Number(match[1]),
    custom: ids.filter((_, i) => match[2][i] === "1"),
  };
  if (match[3]) {
    if (!ids.some((id) => priceGuide(id).kind === "variant")) return;
    rule.packs = match[3] === "4" ? 4 : 5;
  }
  // A query string can describe the controls, never change validated amounts.
  if (rule.custom.some((id) => !supportsPriceLimit(id))) return;
  if (ids.every((id) => rule.custom.includes(id) || sharedLimit(id, rule) === caps[id])) return rule;
}

export function editedCaps(caps: PriceCaps, changes: PriceEdits) {
  const next = { ...caps };
  for (const [id, text] of Object.entries(changes)) {
    const cents = parsePrice(text);
    if (cents === undefined) delete next[id];
    else if (cents !== null) next[id] = cents;
  }
  return next;
}

export function priceControls(ids: string[], caps: PriceCaps, draft?: PriceRule) {
  const rule = draft ?? inferPriceRule(ids, caps);
  const eligible = ids.filter(supportsPriceLimit);
  const multi = eligible.length > 1;
  const custom = eligible.filter((id) => rule.custom.includes(id));
  const linked = eligible.filter((id) => !custom.includes(id) && priceBase(id, rule.packs));

  function setShared(percent: number | null, reset = false): PriceChange {
    const targets = reset ? eligible.filter((id) => percent === null || priceBase(id, rule.packs)) : linked;
    const next = { ...rule, percent, custom: reset ? custom.filter((id) => !targets.includes(id)) : custom };
    return { rule: next, edits: Object.fromEntries(targets.map((id) => [id, priceText(sharedLimit(id, next))])) };
  }
  function edit(id: string, value: string, packs = rule.packs): PriceChange {
    const base = priceBase(id, packs);
    const amount = parsePrice(value);
    const pct = amount && base ? percentAt(base, amount) : undefined;
    const next = { ...rule, ...(packs ? { packs } : {}) };
    if (!multi && (amount === undefined || pct !== undefined)) {
      next.percent = pct ?? null;
      next.custom = [];
    } else if (!custom.includes(id)) {
      next.custom = [...custom, id];
    }
    return { rule: next, edits: { [id]: value } };
  }
  function link(id: string): PriceChange {
    const next = { ...rule, custom: custom.filter((key) => key !== id) };
    return { rule: next, edits: { [id]: priceText(sharedLimit(id, next)) } };
  }
  function choosePacks(id: string, packs: 4 | 5): PriceChange {
    const next = { ...rule, packs };
    if (multi && !custom.includes(id)) {
      return { rule: next, edits: { [id]: priceText(sharedLimit(id, next)) } };
    }
    const before = priceBase(id, rule.packs);
    const pct = before && caps[id] ? percentAt(before, caps[id]) : undefined;
    if (caps[id] && pct === undefined) return { rule: next, edits: {} };
    return edit(id, priceText(priceAt(priceBase(id, packs)!, pct ?? rule.percent ?? 0)), packs);
  }
  return { rule, eligible, multi, custom, linked, setShared, edit, link, choosePacks };
}

export type PriceControls = ReturnType<typeof priceControls> & { change: (value: PriceChange) => void };

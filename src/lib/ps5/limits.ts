import { consoles, money, routes, sellers, type Model } from "./catalog";
import type { Rules } from "./rules";

// Price limits as the setup shows them: a percent over Sony's retail price, an exact amount, or any price.
// A stored limit is always an amount in cents. The highest one the rules accept stands for "any price".
export const anyPrice = 200000;
export const lowestPrice = 10000;
export const presets: { percent: number | null; label: string }[] = [
  { percent: 0, label: "MSRP" },
  { percent: 10, label: "+10%" },
  { percent: 25, label: "+25%" },
  { percent: 50, label: "+50%" },
  { percent: null, label: "Any" },
];
export function capAt(model: Model, percent: number | null) {
  return percent === null ? anyPrice : Math.round((consoles[model].msrp * (100 + percent)) / 100);
}
/** The whole percent a limit stands for, null for any price, undefined for an amount typed by hand. */
export function percentOf(model: Model, cents: number) {
  if (cents >= anyPrice) return null;
  const percent = Math.round(((cents - consoles[model].msrp) * 100) / consoles[model].msrp);
  if (percent >= 0 && percent <= 100 && capAt(model, percent) === cents) return percent;
}
export const capText = (cents: number) => (cents >= anyPrice ? "" : (cents / 100).toFixed(2));
export const capLabel = (cents: number) => (cents >= anyPrice ? "Any price" : money(cents));
/** An empty box asks for any price. Null is an amount the rules would refuse. */
export function parseCap(text: string) {
  const value = text.trim();
  if (!value) return anyPrice;
  if (!/^[0-9]{1,4}(?:\.[0-9]{0,2})?$/.test(value)) return null;
  const [dollars, fraction = ""] = value.split(".");
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, "0"));
  return cents >= lowestPrice && cents < anyPrice ? cents : null;
}

/**
 * The rules the setup sends. It asks for consoles, a price limit and, for Plus, stores. Alert types and
 * retailers are not asked: every online retailer with shipping and queues, plus what the ticked stores add.
 */
export function setupRules(r: Rules): Rules {
  const target = r.stores.some((key) => key.startsWith("target-"));
  const costco = r.stores.some((key) => key.startsWith("costco-"));
  return {
    ...r,
    shops: sellers.filter((s) => s !== "costco" || costco),
    routes: routes.filter(
      (k) => k === "shipping" || k === "queue" || (k === "pickup" && target) || (k === "in-store" && costco),
    ),
    zip: r.stores.length ? r.zip : "",
  };
}

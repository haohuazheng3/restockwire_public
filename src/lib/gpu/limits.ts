import { cards, money, routes, sellers, type Model } from "./catalog";
import { anyPrice, capAt, lowestPrice, type Rules } from "./rules";

// Price limits as the setup shows them: a percent over NVIDIA's price, an exact amount, or any price. A stored
// limit is always an amount in cents. The highest one the rules accept stands for "any price".
export { anyPrice, capAt, lowestPrice };
export type Preset = { percent: number | null; label: string };
const step = (percent: number): Preset => ({ percent, label: percent ? "+" + percent + "%" : "MSRP" });
/** Five choices per card. Street prices sit far over NVIDIA's price, further for the faster cards. */
export function presets(model: Model): Preset[] {
  const steps = model === "5090" ? [0, 100, 150, 200] : [0, 50, 75, 100];
  return [...steps.map(step), { percent: null, label: "Any" }];
}
/** The whole percent a limit stands for, null for any price, undefined for an amount typed by hand. */
export function percentOf(model: Model, cents: number) {
  if (cents >= anyPrice) return null;
  const percent = Math.round(((cents - cards[model].msrp) * 100) / cards[model].msrp);
  if (percent >= 0 && percent <= 300 && capAt(model, percent) === cents) return percent;
}
export const capText = (cents: number) => (cents >= anyPrice ? "" : (cents / 100).toFixed(2));
export const capLabel = (cents: number) => (cents >= anyPrice ? "Any price" : money(cents));
/** An empty box asks for any price. Null is an amount the rules would refuse. */
export function parseCap(text: string) {
  const value = text.trim();
  if (!value) return anyPrice;
  if (!/^[0-9]{1,5}(?:\.[0-9]{0,2})?$/.test(value)) return null;
  const [dollars, fraction = ""] = value.split(".");
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, "0"));
  return cents >= lowestPrice && cents < anyPrice ? cents : null;
}
/** The rules the setup sends. It asks for cards and a price limit. Retailers and alert types are not asked. */
export function setupRules(r: Rules): Rules {
  return { ...r, shops: [...sellers], routes: [...routes] };
}

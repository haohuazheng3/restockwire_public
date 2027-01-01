import { money } from "./catalog";
import { anyCap, defaultCap, highestCap } from "./rules";

// Price limits as the setup shows them: a percent over the lowest Costco price of the same weight, shown in dollars
// whenever that price is known, or any price.
export { anyCap, defaultCap, highestCap };
export type Preset = { percent: number | null; label: string };
export const presets: Preset[] = [
  { percent: 0, label: "Lowest" },
  { percent: 2, label: "+2%" },
  { percent: 5, label: "+5%" },
  { percent: 10, label: "+10%" },
  { percent: null, label: "Any" },
];
/** The top of the slider. */
export const sliderTop = 20;
export const capOf = (percent: number | null) => (percent === null ? anyCap : Math.min(highestCap, Math.max(0, Math.round(percent))));
export const percentOf = (cap: number) => (cap >= anyCap ? null : cap);
/** The price a limit stands for, given the lowest one of that weight. */
export const limitAt = (base: number, cap: number) => Math.round((base * (100 + cap)) / 100);
/** The words of a limit, with dollars when the lowest price of a weight of the group is known. */
export function capWords(cap: number, low?: number, weight?: string) {
  if (cap >= anyCap) return "Any price";
  if (low) return (weight ? weight + " up to " : "Up to ") + money(limitAt(low, cap));
  return cap ? "Lowest price +" + cap + "%" : "Lowest price only";
}
export const capShort = (cap: number) => (cap >= anyCap ? "Any price" : cap ? "+" + cap + "%" : "Lowest");

// Gold readings for the page tests: nothing read yet, and a made-up day with stock, sold-out listings, a listing
// Costco dropped, carried states, price changes and restocks. No figure here comes from Costco.
import { listings } from "../src/lib/gold/listings";
import { baseOf } from "../src/lib/gold/match";
import type { Reading } from "../src/lib/gold/signals";
import type { Snapshot } from "../src/lib/gold/snapshot";
import type { Stretch } from "../src/lib/gold/store";

export const T0 = Date.UTC(2027, 0, 10, 15, 0, 0);
export const empty = (): Snapshot => ({ at: T0, current: new Map(), base: {}, past: [], restocks: [] });
export function sample(at = T0): Snapshot {
  const ounce = 451000;
  const current = new Map<string, Reading>();
  const past: Reading[] = [],
    restocks: Stretch[] = [];
  listings.forEach((l, i) => {
    const over = l.grams < 10 ? 1.09 : l.grams < 31 ? 1.045 : l.kind === "coin" ? 1.035 : 1.012;
    const price = Math.round((ounce * l.grams * over * (1 + (i % 5) * 0.006)) / 31.1035 / 100) * 100 - 1;
    const open = i % 9 === 0,
      gone = i % 17 === 5;
    const d: Reading = {
      key: l.key,
      state: gone ? "unavailable" : open ? "available" : "sold-out",
      price: gone ? null : price,
      // Every thirteenth reading is a carried one: a state with no check time and no price.
      observed: i % 13 === 3 && !open ? 0 : at - 6 * 60_000 - i * 1000,
      hot: open,
      moved: i % 4 === 0 ? at - 3 * 86400_000 : 0,
      seen: open ? at : 0,
    };
    if (d.observed === 0) d.price = null;
    current.set(l.key, d);
    if (i % 6 === 0) {
      const back = at - (i + 2) * 3600_000;
      restocks.push({
        ...d,
        state: "available",
        price,
        observed: back,
        back: true,
        until: open ? null : back + (7 + i) * 60_000,
      });
      past.push({ ...d, state: "available", price, observed: back });
      past.push({ ...d, state: "sold-out", price: price - 4000, observed: back - 86400_000 });
    }
  });
  return {
    at,
    current,
    base: baseOf([...current.values()], at),
    past,
    restocks: restocks.sort((a, b) => b.observed - a.observed),
  };
}

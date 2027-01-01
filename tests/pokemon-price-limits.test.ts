import { describe, expect, it } from "vitest";
import { products } from "@/lib/pokemon/catalog";
import { parsePrice, priceText, validCaps } from "@/lib/pokemon/options";
import { priceGuide } from "@/lib/pokemon/prices";
import {
  decodePriceRule, editedCaps, inferPriceRule, percentAt, priceAt, priceControls,
  type PriceChange,
} from "@/lib/pokemon/priceLimits";
import { setupState, setupUrl, togglePick, toggleVisible, type SetupState } from "@/lib/pokemon/setup";

const regular = products.filter((p) => priceGuide(p.id).kind === "msrp");
const ids = regular.slice(0, 10).map((p) => p.id);
const [box, bundle] = ids;
const tin = "30th-celebration-tin";
const costco = products.filter((p) => p.stores.every((k) => k === "costco")).map((p) => p.id);
const start = (picks = ids) => setupState({ picks: picks.join(","), step: "2" });
const restore = (draft: SetupState) =>
  setupState(Object.fromEntries(new URL(setupUrl(draft), "https://restockwire.com").searchParams));
function update(state: SetupState, action: (c: ReturnType<typeof priceControls>) => PriceChange): SetupState {
  const { rule, edits } = action(priceControls(state.ids, state.caps, state.priceRule));
  const caps = editedCaps(state.caps, edits);
  expect(validCaps(state.ids, caps)).toBe(true);
  return { ...state, priceRule: rule, caps };
}

describe("Pokémon shared and individual price sliders", () => {
  it("rounds from the original cents, reversibly at every 1% mark on every MSRP", () => {
    for (const base of [...regular.map((p) => priceGuide(p.id).cents), 2199, 2999]) {
      for (let pct = 0; pct <= 100; pct++) {
        const cents = priceAt(base, pct);
        expect(percentAt(base, cents)).toBe(pct);
        expect(parsePrice(priceText(cents))).toBe(cents);
      }
    }
    expect(priceAt(4999, 10)).toBe(5499);
    expect(priceAt(2694, 25)).toBe(3368);
    expect(percentAt(4999, 4998)).toBeUndefined();
    expect(percentAt(4999, 5000)).toBeUndefined();
    expect(percentAt(4999, 9999)).toBeUndefined();
  });

  it("applies one rule to ten different prices without compounding, including MSRP, 100% and no limit", () => {
    let state = start();
    expect(state.caps).toEqual(Object.fromEntries(ids.map((id) => [id, priceAt(priceGuide(id).cents, 50)])));
    expect(state.priceRule).toEqual({ percent: 50, custom: [] });
    for (const pct of [13, 100, 0, 27]) {
      state = update(state, (c) => c.setShared(pct));
      expect(state.caps).toEqual(Object.fromEntries(ids.map((id) =>
        [id, Math.round(priceGuide(id).cents * (100 + pct) / 100)])));
      expect(restore(state)).toEqual(state);
    }
    expect(update(state, (c) => c.setShared(null)).caps).toEqual({});
  });

  it("protects custom and uncapped choices even if a shared value matches, and allows rejoining or resetting", () => {
    let state = update(start(), (c) => c.setShared(12));
    state = update(state, (c) => c.edit(box, "65.99"));
    state = update(state, (c) => c.edit(bundle, ""));
    state = update(state, (c) => c.setShared(32));
    expect(state.caps[box]).toBe(6599);
    state = restore({ ...state, step: 3, usd: 10, emailEnabled: true, eventsEnabled: true });
    expect(state.priceRule?.custom).toEqual([box, bundle]);
    state = update(state, (c) => c.setShared(3));
    expect(state.caps[box]).toBe(6599);
    expect(state.caps[bundle]).toBeUndefined();
    state = update(state, (c) => c.link(box));
    expect(state.caps[box]).toBe(5149);
    expect(state.priceRule?.custom).toEqual([bundle]);
    state = update(state, (c) => c.setShared(c.rule.percent, true));
    expect(state.caps[bundle]).toBe(2775);
    expect(state.priceRule?.custom).toEqual([]);
    expect(state).toMatchObject({ step: 3, usd: 10, emailEnabled: true, eventsEnabled: true });
  });

  it("keeps manual cents, rejects invalid edits and preserves exact limits across older drafts", () => {
    let state = update(start(), (c) => c.setShared(8));
    state = update(state, (c) => c.edit(box, "41.37"));
    state = update(state, (c) => c.edit(box, "10000.01"));
    expect(state.caps[box]).toBe(4137);
    expect(update(state, (c) => c.setShared(null)).caps).toEqual({ [box]: 4137 });
    expect(inferPriceRule(state.ids, state.caps)).toEqual({ percent: 8, custom: [box] });
    expect(inferPriceRule([box, bundle], { [box]: 4137, [bundle]: 3200 })).toEqual({ percent: null, custom: [box, bundle] });
    expect(update(state, (c) => c.setShared(null, true)).caps).toEqual({});
  });

  it("adds new picks to the shared limit and drops exceptions when removed", () => {
    let state = update(start([box]), (c) => c.edit(box, "54.99"));
    state = toggleVisible(state, regular.slice(1, 20));
    expect(Object.keys(state.caps)).toHaveLength(20);
    expect(state.caps[bundle]).toBe(2963);
    state = update(state, (c) => c.edit(bundle, "17.41"));
    const removed = togglePick(state, bundle);
    expect(removed.caps[bundle]).toBeUndefined();
    expect(removed.priceRule?.custom).toEqual([]);
    expect(togglePick(restore(removed), bundle).caps[bundle]).toBe(2963);
  });

  it("requires a tin base, keeps both sizes distinct and never caps a Costco bundle", () => {
    let state = update(start([box, tin, ...costco]), (c) => c.setShared(15));
    expect(state.caps).toEqual({ [box]: 5749 });
    state = update(state, (c) => c.choosePacks(tin, 4));
    expect(state.caps[tin]).toBe(2529);
    state = update(restore(state), (c) => c.choosePacks(tin, 5));
    expect(state.caps[tin]).toBe(3449);
    expect(restore(state).priceRule?.packs).toBe(5);
    expect(update(state, (c) => c.setShared(0, true)).caps).toEqual({ [box]: 4999, [tin]: 2999 });
    expect(togglePick(state, tin).priceRule?.packs).toBeUndefined();
    const manual = update(start([box, tin]), (c) => c.edit(tin, "24.97"));
    expect(update(manual, (c) => c.setShared(10, true)).caps[tin]).toBe(2497);
    expect(update(manual, (c) => c.choosePacks(tin, 4)).caps[tin]).toBe(2497);
    expect(priceControls(costco, {}).eligible).toEqual([]);
  });

  it("discards stale or malformed slider metadata without changing checkout cents", () => {
    for (const raw of ["101.0", "-1.0", "1.0", "0.10", "0.0.3", "0.0.4", "any.0", "x"]) {
      expect(decodePriceRule([box], { [box]: 4999 }, raw)).toBeUndefined();
      expect(setupState({ picks: box, caps: "4999", limits: raw }).caps).toEqual({ [box]: 4999 });
    }
    expect(decodePriceRule([costco[0]], {}, "any.1")).toBeUndefined();
  });
});

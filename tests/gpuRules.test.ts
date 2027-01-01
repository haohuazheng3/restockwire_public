import { describe, expect, it } from "vitest";
import { cards, models, routes, sellers } from "@/lib/gpu/catalog";
import { offers } from "@/lib/gpu/listings";
import {
  anyPrice,
  capAt,
  defaultCap,
  defaults,
  lowestPrice,
  matchesPlan,
  normalizeRules,
  validRules,
} from "@/lib/gpu/rules";
import { capLabel, capText, parseCap, percentOf, presets, setupRules } from "@/lib/gpu/limits";
import { matches, selected } from "@/lib/gpu/match";
import { reading } from "@/lib/gpu/signals";

describe("graphics card alert rules", () => {
  it("starts with every retailer, both alert types and a limit over NVIDIA's price for each card", () => {
    const r = defaults(["5090"]);
    expect(validRules(r)).toBe(true);
    expect(r.shops).toEqual([...sellers]);
    expect(r.routes).toEqual([...routes]);
    expect(r.caps).toEqual({ "5090": 599700, "5080": 199800, "5070": 96075 });
    for (const m of models) expect(defaultCap(m)).toBeGreaterThan(cards[m].msrp);
    expect(matchesPlan(r, 5)).toBe(true);
  });

  it("refuses an empty pick, an unknown card, a repeated card and a limit out of range", () => {
    const ok = defaults(["5090", "5070"]);
    for (const bad of [
      { ...ok, models: [] },
      { ...ok, models: ["5090", "5090"] },
      { ...ok, models: ["5060"] },
      { ...ok, shops: [] },
      { ...ok, shops: ["micro-center"] },
      { ...ok, routes: ["pickup"] },
      { ...ok, caps: { ...ok.caps, "5080": lowestPrice - 1 } },
      { ...ok, caps: { ...ok.caps, "5080": anyPrice + 1 } },
      { ...ok, caps: { "5090": 500000 } },
      null,
      "x",
    ])
      expect(validRules(bad), JSON.stringify(bad)).toBe(false);
    expect(normalizeRules({ ...ok, models: ["5070", "5090"] }).models).toEqual(["5090", "5070"]);
  });

  it("offers five limits per card and reads an amount typed by hand", () => {
    for (const m of models) {
      const list = presets(m);
      expect(list).toHaveLength(5);
      expect(list[0]).toEqual({ percent: 0, label: "MSRP" });
      expect(list[4]).toEqual({ percent: null, label: "Any" });
      expect(
        list.some((p) => p.percent === cards[m].capPercent),
        m,
      ).toBe(true);
      for (const p of list) expect(percentOf(m, capAt(m, p.percent))).toBe(p.percent);
    }
    expect(parseCap("5499")).toBe(549900);
    expect(parseCap("12999.5")).toBe(1299950);
    expect(parseCap("")).toBe(anyPrice);
    expect(parseCap("299")).toBeNull();
    expect(parseCap("20000")).toBeNull();
    expect(parseCap("5,499")).toBeNull();
    expect(capText(anyPrice)).toBe("");
    expect(capLabel(anyPrice)).toBe("Any price");
    expect(capLabel(199900)).toBe("$1,999.00");
    const narrowed = { ...defaults(["5080"]), shops: ["newegg" as const], routes: ["shipping" as const] };
    expect(setupRules(narrowed)).toMatchObject({ shops: [...sellers], routes: [...routes] });
  });

  it("alerts for a picked card from the retailer itself, at or under that card's limit", () => {
    const r = defaults(["5090"]);
    const o = offers.find((x) => x.shop === "asus-store" && x.model === "5090")!;
    const other = offers.find((x) => x.shop === "asus-store" && x.model === "5080")!;
    const at = (price: number | null, state = "available" as const) =>
      reading(o, "shipping", 1, state, price, "ASUS Store");
    expect(matches(r, 5, at(r.caps["5090"]))).toBe(true);
    expect(matches(r, 5, at(r.caps["5090"] + 1))).toBe(false);
    expect(matches(r, 5, at(null))).toBe(false);
    expect(matches(r, 5, reading(o, "shipping", 1, "marketplace", 100000, "Some Shop"))).toBe(false);
    expect(matches(r, 5, reading(o, "shipping", 1, "sold-out", 100000))).toBe(false);
    expect(matches(r, 5, reading(other, "shipping", 1, "available", 100000))).toBe(false);
    expect(matches({ ...r, caps: { ...r.caps, "5090": anyPrice } }, 5, at(1900000))).toBe(true);
    const queue = offers.find((x) => x.shop === "best-buy" && x.model === "5090")!;
    expect(matches(r, 5, reading(queue, "queue", 1, "open", 199999))).toBe(true);
    expect(selected(r, o, "queue", "")).toBe(false);
    expect(selected(r, o, "shipping", "1375")).toBe(false);
  });
});

import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi } from "vitest";

vi.mock("next/image", () => ({ default: (p: { alt: string; src: string }) => h("img", { alt: p.alt, src: p.src }) }));

import { PriceLimit, invalidPrice } from "../src/components/ps5/Price";
import { consoles, models, type Model } from "../src/lib/ps5/catalog";
import { anyPrice, capAt, capLabel, capText, parseCap, percentOf, presets, setupRules } from "../src/lib/ps5/limits";
import { defaults, matchesPlan, standardOnly, validRules, type Rules } from "../src/lib/ps5/rules";
import { selectionError } from "../src/lib/ps5/selection";

// The PS5 setup is the Pokémon setup with consoles in it (the owner, 2026-12-28): consoles, then the
// price limit, then the plan. Alert types and retailers are not asked. They stay at their defaults.
const picks: Model[][] = [["disc"], ["digital"], ["pro"], ["disc", "pro"], ["pro", "digital", "disc"]];

describe("PS5 setup", () => {
  it("asks for neither alert types nor retailers, in the sheet the Pokémon setup uses", () => {
    const setup = readFileSync("src/components/ps5/Setup.tsx", "utf8");
    expect(setup).not.toMatch(/>Alert types<|>Retailers<|<Choices\b|<Products\b|from "\.\/Dialog"/);
    for (const part of ["alert-dialog pokemon-setup-dialog", "pokemon-steps", "pokemon-stage", "pokemon-actions"])
      expect(setup, part).toContain(part);
    const pokemon = readFileSync("src/components/pokemon/PokemonSetup.tsx", "utf8");
    const steps = '["Products", "Options", "Plan"]';
    expect(setup).toContain(steps);
    expect(pokemon).toContain(steps);
    for (const text of ["Next →", "Back", "Choose a monthly plan", "Confirm your alerts", 'aria-label="Your alerts"']) {
      expect(setup, text).toContain(text);
      expect(pokemon, text).toContain(text);
    }
  });

  it("never opens payment by itself: a visitor confirms the picks, verifies an email, then taps a plan", () => {
    const setup = readFileSync("src/components/ps5/Setup.tsx", "utf8");
    // The third step of a visitor is the card with the email form under it, whatever plan a draft carried.
    expect(setup).toContain("const emailStage = step === 3 && !auth;");
    expect(setup.indexOf("{picksCard(true)}")).toBeGreaterThan(-1);
    expect(setup.indexOf("{picksCard(true)}")).toBeLessThan(setup.indexOf("<EmailSignIn"));
    // Checkout has one caller, the plan row. Nothing after the code calls it.
    expect(setup.match(/void checkout\(/g)).toHaveLength(1);
    expect(setup).not.toMatch(/direct\.current|Change plan|Sign in or join/);
    // The plans come before the card on the screen an account sees.
    expect(setup.indexOf("{picksCard(false)}")).toBeGreaterThan(setup.indexOf('aria-label="Monthly PS5 plans"'));
    // The benefits come right under the plans, before the Stripe note and the card. The card shows the consoles only.
    const order = ['aria-label="Monthly PS5 plans"', 'aria-label="Included in the plans"', "Confirm on Stripe.", "{picksCard(false)}"].map((t) => setup.indexOf(t));
    expect(order.every((at, i) => at > (order[i - 1] ?? -1))).toBe(true);
    expect(setup).toContain("Instant push alerts");
    // Under "Choose a monthly plan": the number of consoles, and no other chip.
    const count = setup.slice(setup.indexOf("data-plan-count"), setup.indexOf('aria-label="Monthly PS5 plans"'));
    expect(count.match(/<span/g)).toHaveLength(1);
    expect(count).toContain('" console" : " consoles"');
    expect(count).not.toContain("benefits[0]");
    expect(setup).not.toMatch(/Edit preferences|Edit price limit/);
    // No stock reading is asked for anywhere in the sheet.
    expect(setup).not.toMatch(/\/live|checkedAt|stale/);
  });

  it("sends the default retailers and alert types whatever the draft carried", () => {
    for (const chosen of picks) {
      const odd: Rules = { ...defaults(chosen), shops: ["costco"], routes: ["in-store"], zip: "55403" };
      const online = standardOnly(setupRules(odd));
      expect(matchesPlan(online, 5), chosen.join()).toBe(true);
      expect(selectionError(online, 5), chosen.join()).toBeNull();
      expect(online.routes).toEqual(["shipping", "queue"]);
      expect(online.shops).not.toContain("costco");
      expect(online.shops).toHaveLength(6);
      expect(online.zip).toBe("");
    }
  });

  it("adds only what the ticked stores need for Plus", () => {
    const target = setupRules({ ...defaults(["pro"]), stores: ["target-1375"], zip: "55403" });
    expect(target.routes).toEqual(["shipping", "queue", "pickup"]);
    expect(target.shops).not.toContain("costco");
    const both = setupRules({ ...defaults(["disc", "pro"]), stores: ["target-1375", "costco-377"], zip: "55403" });
    expect(both.routes).toEqual(["shipping", "queue", "pickup", "in-store"]);
    expect(both.shops).toContain("costco");
    for (const r of [target, both]) {
      expect(matchesPlan(r, 8)).toBe(true);
      expect(selectionError(r, 8)).toBeNull();
      expect(matchesPlan(standardOnly(r), 5)).toBe(true);
    }
  });

  it("offers limits the rules accept for every console", () => {
    expect(presets.map((p) => p.label)).toEqual(["MSRP", "+10%", "+25%", "+50%", "Any"]);
    for (const { percent } of presets) {
      const caps = { disc: capAt("disc", percent), digital: capAt("digital", percent), pro: capAt("pro", percent) };
      expect(validRules({ ...defaults(["pro"]), caps }), String(percent)).toBe(true);
      for (const m of models) expect(percentOf(m, caps[m]), m + percent).toBe(percent);
    }
    expect(capAt("pro", 0)).toBe(consoles.pro.msrp);
    expect(capAt("disc", 10)).toBe(71499);
    expect(capAt("pro", null)).toBe(anyPrice);
    expect(capLabel(anyPrice)).toBe("Any price");
    expect(capLabel(71499)).toBe("$714.99");
    expect(capText(anyPrice)).toBe("");
    // An amount typed by hand is never rounded to a percent.
    expect(percentOf("disc", 70000)).toBeUndefined();
    expect(percentOf("disc", 58499)).toBeUndefined();
  });

  it("reads a typed amount, and an empty box as any price", () => {
    expect(parseCap("")).toBe(anyPrice);
    expect(parseCap(" 714.99 ")).toBe(71499);
    expect(parseCap("700")).toBe(70000);
    expect(parseCap("1999.99")).toBe(199999);
    for (const bad of ["95", "99.99", "2000", "7149.9", "abc", "-700", "700.999", "1e3"])
      expect(parseCap(bad), bad).toBeNull();
    expect(invalidPrice(["disc", "pro"], { pro: "95" })).toBe(true);
    expect(invalidPrice(["disc"], { pro: "95" })).toBe(false);
    expect(invalidPrice(["disc", "pro"], { pro: "", disc: "700" })).toBe(false);
  });

  it("draws the price limit as the Pokémon setup does", () => {
    const set = () => {};
    const many = renderToStaticMarkup(h(PriceLimit, { r: defaults(["pro", "disc"]), set }));
    expect(many.match(/aria-pressed="(true|false)"[^>]*>(?:<[^>]+>)*([^<]+)</g)?.length).toBeGreaterThanOrEqual(5);
    for (const text of [
      "MSRP",
      "+10%",
      "+25%",
      "+50%",
      "Any",
      "At or below MSRP on each console",
      "Set a price per console",
    ])
      expect(many, text).toContain(text);
    expect(many.indexOf("PS5 Slim Disc")).toBeLessThan(many.indexOf("PS5 Pro"));
    const one = renderToStaticMarkup(h(PriceLimit, { r: defaults(["disc"]), set }));
    expect(one).toContain("Up to $649.99 · MSRP $649.99");
    expect(one).toContain("Set an exact price");
    const mixed = {
      ...defaults(["disc", "pro"]),
      caps: { disc: capAt("disc", 25), digital: capAt("digital", 25), pro: 99900 },
    };
    expect(renderToStaticMarkup(h(PriceLimit, { r: mixed, set }))).toContain("1 custom price set");
    const any = { ...defaults(["disc"]), caps: { disc: anyPrice, digital: anyPrice, pro: anyPrice } };
    expect(renderToStaticMarkup(h(PriceLimit, { r: any, set }))).toContain("Alerts at any price");
    const store = { ...defaults(["disc"]), stores: ["costco-377"], zip: "55403" };
    expect(renderToStaticMarkup(h(PriceLimit, { r: store, set }))).toContain(
      "Costco warehouse alerts have no price check.",
    );
  });
});

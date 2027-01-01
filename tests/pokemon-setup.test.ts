import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi } from "vitest";
import { priceGuide } from "@/lib/pokemon/prices";
import { products } from "@/lib/pokemon/catalog";
import {
  setupState,
  setupUrl,
  setupFromQuery,
  expansions,
  selectedPlan,
  toggleGroup,
  togglePick,
  mergeChoices,
} from "@/lib/pokemon/setup";
import { decodeCaps, encodeCaps, parsePrice, priceText } from "@/lib/pokemon/options";
import { PokemonSetup, writeSetupHistory } from "@/components/pokemon/PokemonSetup";

vi.mock("@clerk/nextjs", () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: false }), useSignIn: () => ({}), useSignUp: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/components/ui/PendingLink", () => ({ PendingLink: (props: Record<string, unknown>) => createElement("a", props) }));
const ids = products.map((p) => p.id);
const parse = (url: string) => setupState(Object.fromEntries(new URL(url, "https://restockwire.com").searchParams));
describe("Pokémon setup", () => {
  it.each([
    ["target,amazon", "15s"],
    ["walmart,amazon", "5s"],
    ["target,walmart", "60s / 120s"],
    ["target,walmart,gamestop", "60s / 120s"],
    ["", "5s / 15s / 60s / 120s"],
  ])("keeps setup benefits retailer-neutral with exclusions %s", (exclude, targets) => {
    const initial = setupState({ step: "3", picks: "30th-celebration-elite-trainer-box", exclude });
    const markup = renderToStaticMarkup(createElement(PokemonSetup, { initial, signed: true }));
    const benefits = markup.match(/<ul aria-label="Included in every plan"[^>]*>(.*?)<\/ul>/)?.[1] ?? "";
    expect([...benefits.matchAll(/<strong[^>]*>(.*?)<\/strong>/g)].map((m) => m[1])).toEqual([
      "Alerts skip the 5+ min public delay",
      "Instant phone alerts",
      "All retailers included",
    ]);
    expect(benefits).not.toMatch(/Walmart|Target|Amazon|GameStop|Costco|<p\b/i);
    expect(markup).toContain("Checks as fast as 5s</span>");
    expect(markup).not.toContain("Your checks");
    expect(targets).toBeTruthy();
    expect(markup).not.toMatch(/Featured offer 60s|Other sellers 120s/);
    expect(markup).toContain("In-store checks cover Costco item 2007495.");
  });
  it("shows all individual products without requiring a series or a plan", () => {
    expect(setupState({ step: "3", plan: "30" }).step).toBe(1);
    const markup = renderToStaticMarkup(createElement(PokemonSetup, { initial: setupState({}) }));
    expect(markup.match(/type="checkbox"/g)).toHaveLength(products.length);
    expect(markup).not.toContain('checked=""');
    expect(markup).not.toContain('type="radio"');
    expect(markup).toContain("Filter by series");
    expect(markup).toContain("Search products or stores");
    const preset = setupState({ add: ids[0] });
    expect(preset).toMatchObject({ step: 1, series: [], ids: [ids[0]], caps: {}, emailEnabled: false });
    expect(parse(setupFromQuery({ add: ids[0] }, "/account/pokemon"))).toEqual(preset);
    expect(setupState({ series: products[0].set, step: "3" })).toMatchObject({ step: 1, ids: [] });
    expect(setupState({ series: "bogus", step: "2", picks: ["bogus", ids[0]], add: "unlisted" }).step).toBe(1);
    expect(setupState({ plan: "10" }).usd).toBe(10);
    expect(setupState({ plan: "30" }).usd).toBe(0);
    expect(selectedPlan(setupState({ picks: ids.slice(0, 20).join(","), plan: "30" })).usd).toBe(20);
    expect(setupState({}, [ids[3], ids[1]]).ids).toEqual([ids[3], ids[1]]);
  });
  it("uses series as filters and requires an explicit action to select a group", () => {
    const group = expansions[0];
    const other = products.find((p) => p.set !== group.key)!;
    const filtered = setupState({ series: group.key });
    expect(filtered.ids).toEqual([]);
    const markup = renderToStaticMarkup(createElement(PokemonSetup, { initial: filtered }));
    expect(markup.match(/type="checkbox"/g)).toHaveLength(group.items.length);
    expect(markup).not.toContain('checked=""');
    const both = togglePick(togglePick(filtered, other.id), ids[0]);
    expect(parse(setupUrl({ ...both, series: [] })).ids).toEqual([other.id, ids[0]]);
    const selected = toggleGroup(both, group.key);
    expect(selected.ids).toEqual([other.id, ...group.items.map((p) => p.id)]);
    expect(toggleGroup(selected, group.key).ids).toEqual([other.id]);
    const full = setupState({ picks: ids.slice(-20).join(",") });
    expect(toggleGroup(full, group.key)).toBe(full);
  });
  it("puts five price presets ahead of the collapsed per-product editors, for ten products or one", () => {
    const picks = products.filter((p) => priceGuide(p.id).kind === "msrp").slice(0, 10);
    const render = (count: number) => renderToStaticMarkup(createElement(PokemonSetup, {
      initial: setupState({ picks: picks.slice(0, count).map((p) => p.id).join(","), step: "2" }),
    }));
    const many = render(10);
    expect(many.match(/aria-label="Price limit for all products"/g)).toHaveLength(1);
    for (const label of ["MSRP", "+10%", "+25%", "+50%", "Any"]) expect(many).toContain(">" + label + "</button>");
    expect(many).toContain('aria-label="Any price"');
    expect(many.match(/aria-pressed="true"[^>]*>\+50%</g)).toHaveLength(1);
    expect(many).toContain("Up to 50% above MSRP on each product");
    expect(many.indexOf("Price limit for all products")).toBeLessThan(many.indexOf("Price increase for " + picks[0].title));
    expect(many).not.toContain("Price increase for all products");
    expect(many.match(/<details class="group\/price/g)).toHaveLength(10);
    expect(many.match(/type="range"/g)).toHaveLength(10);
    expect(many).toContain('min="0" max="100" step="1"');
    expect(many).toContain("Set a price per product");
    expect(many).not.toMatch(/<details[^>]* open=/);
    const one = render(1);
    expect(one).toContain('aria-label="Price limit for this product"');
    expect(one.match(/aria-pressed="true"[^>]*>\+50%</g)).toHaveLength(1);
    expect(one).toMatch(/Up to \$[\d.]+ · MSRP \$[\d.]+/);
    expect(one).toContain("Set an exact price");
    expect(one.match(/type="range"/g)).toHaveLength(1);
    expect(one).toContain("Maximum price in USD for " + picks[0].title);
  });
  it("keeps opt-in and exact price ceilings across sign-in, cancellation and individual edits", () => {
    const state = setupState({ picks: ids.slice(0, 3).join(","), step: "2", caps: "1.0.999999", mail: "1" });
    expect(state).toMatchObject({ caps: { [ids[0]]: 1, [ids[2]]: 999999 }, emailEnabled: true });
    expect(parse(setupUrl(state))).toEqual(state);
    expect(parse(setupFromQuery({ picks: state.ids.join(","), cancelled: "1", caps: "1.0.999999", mail: "1" }))).toEqual({
      ...state,
      step: 3,
    });
    expect(togglePick(state, ids[0]).caps).toEqual({ [ids[2]]: 999999 });
    const html = renderToStaticMarkup(createElement(PokemonSetup, { initial: state }));
    expect(html.match(/Maximum price in USD for/g)).toHaveLength(3);
    expect(html).toContain("9999.99");
    expect(html).not.toMatch(/Phone Push|Email me Pokémon restocks|Release alerts|Allow notifications|Retailers for all/);
    expect(html).toContain('type="range"');
    expect(html).not.toContain('type="radio"');
    expect(setupState({ picks: "bogus," + ids[0], caps: "75.500", mail: "1" })).toMatchObject({ caps: {}, emailEnabled: false });
    expect(setupState({}, [ids[0]], { [ids[0]]: 99 }).caps).toEqual({ [ids[0]]: 99 });
  });
  it("keeps release alerts opt-in separate from email through sign-in and cancellation", () => {
    const query = { picks: ids[0], step: "2", events: "1" };
    const draft = setupState(query);
    expect(draft).toMatchObject({ eventsEnabled: true, emailEnabled: false });
    expect(parse(setupUrl(draft))).toEqual(draft);
    expect(parse(setupFromQuery({ ...query, cancelled: "1", step: "3" }))).toEqual({ ...draft, step: 3 });
    expect(setupState({ mail: "1", picks: ids[0] }).eventsEnabled).toBe(false);
    expect(setupState({ ...query, picks: ids[0] + ",other" }).eventsEnabled).toBe(false);
    expect(togglePick(draft, ids[0]).eventsEnabled).toBe(false);
  });
  it("takes a one-product reference cap from the catalog and carries it through sign-in", () => {
    for (const id of ids) {
      const picked = setupState({ add: id, msrp: "1" });
      expect(picked.caps).toEqual(priceGuide(id).kind === "msrp" ? { [id]: priceGuide(id).cents } : {});
      expect(parse(setupUrl(picked))).toEqual(picked);
    }
    expect(setupState({ add: ids[0], msrp: "50000" }).caps).toEqual({});
    expect(setupState({ add: "other", msrp: "1" }).caps).toEqual({});
  });
  it("accepts exact dollar amounts or blank and rejects malformed limits", () => {
    expect(parsePrice("  ")).toBeUndefined();
    for (const text of ["-1", "0", "0.00", "1e2", "0.001", "10000", "abc", "."]) expect(parsePrice(text)).toBeNull();
    for (const cents of [1, 10, 100, 9999, 999999]) expect(parsePrice(priceText(cents))).toBe(cents);
    expect(parsePrice(".99")).toBe(99);
    const picks = ids.slice(0, 2);
    expect(decodeCaps(picks, encodeCaps(picks, { [ids[1]]: 999999 }))).toEqual({ [ids[1]]: 999999 });
    for (const bad of ["1", "0.0.0", "0.0001", "999999.1000000", "0.-1"]) expect(decodeCaps(picks, bad)).toBeNull();
  });
  it("ignores retired products in old setup links and saved lists without displacing current selections", () => {
    // Delta Reign and Pitch Black returned on 2026-12-28. These ids and series stay unknown.
    const retired = [
      "perfect-order-elite-trainer-box",
      "journey-together-elite-trainer-box",
      "surging-sparks-booster-bundle",
    ];
    expect(expansions).toHaveLength(15);
    expect(expansions.flatMap((s) => s.items)).toHaveLength(products.length);
    const previous = [ids[1], ...retired, ids[0]];
    expect(setupState({}, previous).ids).toEqual([ids[1], ids[0]]);
    const restored = setupState({
      step: "3",
      series: "perfect-order,journey-together,surging-sparks",
      picks: previous.join(","),
      plan: "5",
    });
    expect(restored).toMatchObject({ step: 3, series: ["perfect-order"], ids: [ids[1], ids[0]], usd: 5 });
    for (const add of retired) expect(setupState({ add })).toMatchObject({ step: 1, series: [], ids: [], usd: 0 });
  });
  it.each([
    [1, 5],
    [2, 5],
    [3, 5],
    [5, 5],
    [6, 10],
    [10, 10],
    [11, 20],
    [20, 20],
  ])("recommends the lowest price covering %i products", (count, usd) => {
    expect(selectedPlan(setupState({ step: "3", picks: ids.slice(0, count).join(","), plan: "5" })).usd).toBe(usd);
  });
  it("keeps an explicit larger tier and round-trips a full, ordered list through sign-in", () => {
    const state = setupState({
      picks: ids.slice(0, 20).reverse().join(","),
      mail: "1",
      events: "1",
      caps: Array(20).fill("999999").join("."),
      series: expansions.map((g) => g.key).join(","),
      plan: "20",
      step: "3",
    });
    expect(selectedPlan(setupState({ add: ids[0], plan: "20" })).usd).toBe(20);
    expect(togglePick(state, ids[20])).toBe(state);
    expect(parse(setupUrl(state))).toEqual(state);
    const guest = renderToStaticMarkup(createElement(PokemonSetup, { initial: state }));
    expect(guest).toContain('type="email"');
    expect(guest).not.toContain("Checkout ·");
    expect(guest).not.toContain("Choose a monthly plan");
    const markup = renderToStaticMarkup(createElement(PokemonSetup, { initial: state, signed: true }));
    expect(markup.match(/aria-label="Checkout ·/g)).toHaveLength(3);
    expect(markup.match(/aria-label="Checkout ·[^>]+disabled=""/g)).toHaveLength(2);
    expect(markup).toContain("Alerts skip the 5+ min public delay");
    expect(markup).toContain("Instant phone alerts");
    expect(markup).toContain("All retailers included");
    expect(markup).not.toContain("as soon as two checks confirm a restock");
    expect(markup).not.toContain("$30");
  });
  it("only carries recognized fields to the signed-in dashboard", () => {
    const url = setupFromQuery(
      { picks: [ids[0], ids[0], "other", ids[1]].join(","), plan: "9", cancelled: "1" },
      "/account/pokemon",
    );
    expect(url).toMatch(/^\/account\/pokemon\?step=3/);
    expect(url).toContain("&cancelled=1");
    expect(parse(url).ids).toEqual(ids.slice(0, 2));
    expect(parse(url).usd).toBe(0);
    expect(setupState({ picks: ids.join(",") }).ids).toHaveLength(20);
  });
  it("does not silently discard a paid product or partially apply a draft", () => {
    expect(mergeChoices([ids[0]], ids.slice(0, 2), 2).ids).toEqual(ids.slice(0, 2));
    expect(mergeChoices([ids[0]], ids.slice(0, 3), 2)).toEqual({ ids: [ids[0]], full: true, additions: ids.slice(1, 3) });
  });
  it("pins a product-page selection and opens only its series", () => {
    const item = products.at(-1)!;
    const markup = renderToStaticMarkup(createElement(PokemonSetup, { initial: setupState({ add: item.id }) }));
    expect(markup.match(/aria-expanded="true"/g)).toHaveLength(1);
    expect(markup.match(/type="checkbox"[^>]*aria-label="([^"]+)"/)?.[1]).toBe(item.title);
    expect(markup.match(/type="checkbox"[^>]*checked=""/g)).toHaveLength(1);
  });

  it.each([1, 2, 6, 11, 20])("shows only monthly fees throughout step three for %i products, keeping the alert limits", (n) => {
    const picks = ids.slice(0, n);
    const state = setupState({ picks: picks.join(","), caps: picks.map((_, i) => 4321 + i).join("."), step: "3" });
    const expected = n <= 5 ? "$5" : n <= 10 ? "$10" : "$20";
    expect(state.caps[picks[0]]).toBe(4321);
    const guest = renderToStaticMarkup(createElement(PokemonSetup, { initial: state }));
    const plans = renderToStaticMarkup(createElement(PokemonSetup, { initial: state, signed: true }));
    const amounts = (html: string) => html.replace(/<[^>]+>/g, "").match(/\$\d+(?:\.\d+)?/g);
    // A visitor sees one fee, on the card over the email field: the plan that holds the picks. The three plans
    // come after the code.
    expect(amounts(guest)).toEqual([expected]);
    expect(amounts(plans)).toEqual(["$5", "$10", "$20"]);
    // The card names the first pick and counts them all.
    expect(guest).toContain(products.find((p) => p.id === picks[0])!.title);
    expect(guest).toContain('aria-label="Edit products · ' + n + (n === 1 ? " product" : " products") + '"');
    for (const html of [guest, plans]) {
      expect(html).not.toMatch(/Item limit|Up to \$|Any price|Stock only| capped|\$43\.\d\d/);
    }
    expect(plans).toContain("Review products");
    expect(parse(setupUrl(state)).caps).toEqual(state.caps);
    const options = renderToStaticMarkup(createElement(PokemonSetup, { initial: { ...state, step: 2 } }));
    expect(options).toContain("43.21");
  });
  it("asks a visitor to confirm the picks and verify an email before any plan can be bought", () => {
    const initial = setupState({ step: "3", picks: ids[0] });
    // A visitor first: the picks to confirm, then the email field. Nothing here picks a plan or opens checkout.
    const guest = renderToStaticMarkup(createElement(PokemonSetup, { initial }));
    expect(guest).toContain("Confirm your alerts");
    expect(guest).toContain('data-setup-stage="email"');
    expect(guest).toContain("5 products · $5/mo");
    // The card shows the picks only: one speed line for every pick, no retailer or price row.
    expect(guest).toContain("Checks as fast as 5s");
    expect(guest).toContain("Instant push alerts");
    expect(guest).not.toMatch(/Edit preferences|Edit price limit|Your checks/);
    expect(guest).toContain("Send code");
    expect(guest.indexOf('aria-label="Your alerts"')).toBeGreaterThan(-1);
    expect(guest.indexOf('aria-label="Your alerts"')).toBeLessThan(guest.indexOf('type="email"'));
    expect(guest).toContain(">Back</button>");
    expect(guest).not.toMatch(/data-pokemon-checkout|Checkout ·|Choose ·|Monthly Pokémon plans|Choose a monthly plan|Change plan|Confirm on Stripe|Continue with Google|Email alerts|Phone Push|Review products/);
    // A plan a link named shows on the card while it holds the picks. One that is too small gives way.
    expect(renderToStaticMarkup(createElement(PokemonSetup, { initial: { ...initial, usd: 10 } }))).toContain("10 products · $10/mo");
    const many = setupState({ step: "3", picks: ids.slice(0, 6).join(","), plan: "5" });
    expect(renderToStaticMarkup(createElement(PokemonSetup, { initial: many }))).toContain("10 products · $10/mo");
    // After the code: the plans, each row the button that opens its checkout, ahead of the card and the list.
    // Buying never waits for a stock check.
    const ready = renderToStaticMarkup(createElement(PokemonSetup, { initial, signed: true }));
    expect(ready).not.toMatch(/Waiting for a recent check|temporarily unavailable|Check again|>Unavailable</);
    expect(ready).not.toContain('type="email"');
    expect(ready).toContain("Choose a monthly plan");
    // Under the title: the number of products, and no other chip.
    const count = ready.slice(ready.indexOf("data-plan-count"), ready.indexOf('aria-label="Monthly Pok'));
    expect(count.match(/<span/g)).toHaveLength(1);
    expect(count).toMatch(/>\d+ products?<\/span>/);
    expect(count).not.toMatch(/Checks as fast|Instant push/);
    expect(ready).toMatch(/aria-label="Checkout · \$5\/mo · 5 products"(?! disabled)/);
    expect(ready.indexOf('aria-label="Your alerts"')).toBeGreaterThan(ready.lastIndexOf('aria-label="Checkout ·'));
    // The benefits come right under the plans, before the Stripe note and the card.
    const order = ['aria-label="Checkout ·', 'aria-label="Included in every plan"', "Confirm on Stripe", 'aria-label="Your alerts"'].map((t) => ready.lastIndexOf(t));
    expect(order.every((at, i) => at > (order[i - 1] ?? -1))).toBe(true);
    expect(ready.indexOf("Review products")).toBeGreaterThan(ready.lastIndexOf('aria-label="Checkout ·'));
    expect(ready).toContain("Confirm on Stripe");
    expect(ready).not.toContain("Email alerts");
  });
  it("writes exactly one URL per step even when Next marks history objects as internal", () => {
    const urls: string[] = [];
    function nextWrite(data: { __NA?: boolean }, _title: string, url?: string | URL | null) {
      if (data.__NA) return;
      data.__NA = true;
      if (url) urls.push(String(url));
    }
    const history = { state: {}, replaceState: vi.fn(nextWrite), pushState: vi.fn(nextWrite) };
    writeSetupHistory(history, "a", "?step=2", true);
    history.state = { pokemonFlow: "a" };
    writeSetupHistory(history, "a", "?step=2&mail=1", false);
    writeSetupHistory(history, "a", "?step=3&mail=1", true);
    expect(urls).toEqual(["?step=2", "?step=2&mail=1", "?step=3&mail=1"]);
    expect(history.pushState).toHaveBeenCalledTimes(2);
    expect(history.replaceState).toHaveBeenCalledTimes(2);
  });
});

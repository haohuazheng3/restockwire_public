import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi } from "vitest";

vi.mock("next/image", () => ({ default: (p: { alt: string; src: string }) => h("img", { alt: p.alt, src: p.src }) }));

import { Choices, Products, limitNames, optionError } from "../src/components/gpu/Choices";
import { PriceLimit, ceiling, invalidPrice, sliderTop } from "../src/components/gpu/Price";
import { draftLife, pack, start } from "../src/components/gpu/draft";
import { cards, fastChecksTag, models, routes, sellers, type Model } from "../src/lib/gpu/catalog";
import {
  anyPrice,
  capAt,
  capLabel,
  capText,
  lowestPrice,
  parseCap,
  percentOf,
  presets,
  setupRules,
} from "../src/lib/gpu/limits";
import { defaultCap, defaults, matchesPlan, normalizeRules, validRules, type Rules } from "../src/lib/gpu/rules";
import { testPayload } from "../src/lib/push/payload";

// The graphics card setup is the PS5 setup with cards in it: cards, then the price limit, then the plan.
// Alert types and retailers are not asked. They stay at their defaults. One plan, online retailers only.
const picks: Model[][] = [["5090"], ["5080"], ["5070"], ["5090", "5070"], ["5070", "5080", "5090"]];
const read = (file: string) => readFileSync(file, "utf8");
const setup = read("src/components/gpu/Setup.tsx");
const dashboard = read("src/components/gpu/Dashboard.tsx");
const signIn = read("src/components/alerts/EmailSignIn.tsx");
const set = () => {};

describe("graphics card setup: the sheet", () => {
  it("asks for neither alert types nor retailers, in the sheet the PS5 and Pokémon setups use", () => {
    expect(setup).not.toMatch(
      />Alert types<|>Retailers<|<Choices\b|<Products\b|from "\.\/Dialog"|shopNames|routeLabel/,
    );
    for (const part of ["alert-dialog pokemon-setup-dialog", "pokemon-steps", "pokemon-stage", "pokemon-actions"])
      expect(setup, part).toContain(part);
    const ps5 = read("src/components/ps5/Setup.tsx");
    const steps = '["Products", "Options", "Plan"]';
    expect(setup).toContain(steps);
    expect(ps5).toContain(steps);
    for (const text of ["Next →", "Back", "Choose a monthly plan", "Confirm your alerts", 'aria-label="Your alerts"']) {
      expect(setup, text).toContain(text);
      expect(ps5, text).toContain(text);
    }
    // The second step is the price limit and nothing else.
    const second = setup.slice(setup.indexOf("{step === 2 && ("), setup.indexOf("{step === 3 &&"));
    expect(second).toContain("<PriceLimit r={r} set={set} edits={edits} onEdits={setEdits} />");
    expect(second.match(/<[A-Z]\w*/g)).toEqual(["<PriceLimit"]);
  });

  it("never opens payment by itself: a visitor confirms the picks, verifies an email, then taps the plan", () => {
    // The third step of a visitor is the card with the email form under it.
    expect(setup).toContain("const emailStage = step === 3 && !auth;");
    expect(setup.indexOf("{picksCard(true)}")).toBeGreaterThan(-1);
    expect(setup.indexOf("{picksCard(true)}")).toBeLessThan(setup.indexOf("<EmailSignIn"));
    // Checkout has one caller, the plan row. Nothing after the code calls it.
    expect(setup.match(/void checkout\(/g)).toHaveLength(1);
    expect(setup).toContain('await post({ action: "checkout", usd: p, rules })');
    expect(setup).toContain("const picked = () => normalizeRules(setupRules(r));");
    expect(setup).toContain("const rules = picked();");
    expect(setup).toContain("if (to === 3) trackOptions(picked());");
    // The plan row waits for the plan check: it is drawn, and counted, once.
    expect(setup).toContain("const waiting = step === 3 && auth && (!answered || !isLoaded);");
    expect(setup).not.toMatch(/direct\.current|Change plan|Sign in or join/);
    // The plan, the benefits right under it, the Stripe note, then the card. The card shows the cards only.
    const order = [
      'aria-label="Monthly graphics card plans"',
      'aria-label="Included in the plan"',
      "Confirm on Stripe.",
      "{picksCard(false)}",
    ].map((t) => setup.indexOf(t));
    expect(order.every((at, i) => at > (order[i - 1] ?? -1))).toBe(true);
    // Under "Choose a monthly plan": the number of cards, and no other chip.
    const line = setup.slice(
      setup.indexOf("data-plan-count"),
      setup.indexOf('aria-label="Monthly graphics card plans"'),
    );
    expect(line.match(/<span/g)).toHaveLength(1);
    expect(line).toContain("{count(chosen.length)}");
    expect(line).not.toMatch(/benefits|fastChecksTag/);
    expect(setup).toContain('const count = (n: number) => n + (n === 1 ? " card" : " cards");');
    // No stock reading is asked for anywhere in the sheet.
    expect(setup).not.toMatch(/\/live|checkedAt|stale|snapshot/);
  });

  it("shows the picked cards only on the confirm card, with three chips before the code", () => {
    const card = setup.slice(setup.indexOf("const picksCard ="), setup.indexOf('if (typeof document === "undefined")'));
    expect(card).toContain("<CardThumb model={m} small />");
    expect(card).toContain("{label(m)}");
    // No price limit line, no retailer wording.
    expect(card).not.toMatch(/capLabel|ceiling|caps\[|Price limit|retailer|sellers|shops/i);
    const chips = card.slice(card.indexOf("{withPlan && ("));
    expect(chips.match(/<span/g)).toHaveLength(3);
    expect(chips).toContain("{planName(prices[0])} · ${prices[0]}/mo");
    expect(chips).toContain("{benefits[0]}");
    expect(chips).toContain("Instant push alerts");
    expect(setup).toMatch(/const benefits = \[fastChecksTag, /);
    expect(fastChecksTag).toBe("Checks as fast as 5s");
  });

  it("states one speed, never says fastest, and never points at going back or a lower plan", () => {
    for (const [name, source] of [
      ["Setup", setup],
      ["Price", read("src/components/gpu/Price.tsx")],
      ["Choices", read("src/components/gpu/Choices.tsx")],
      ["Dashboard", dashboard],
      ["page", read("src/app/account/gpu/page.tsx")],
    ]) {
      expect(source, name).not.toMatch(/fastest|cadence|fastSeconds|formatRate/i);
      // No interval of its own: the one speed comes from the catalog (class names such as min-h-7 are not copy).
      expect(source, name).not.toMatch(/\bevery \d|(?<![-\w.])\d+\s?(?:s|sec|secs|seconds?|min|mins|minutes?)\b/);
      // No emoji.
      expect(source, name).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}]/u);
    }
    expect(setup).not.toMatch(/go back|downgrade|lower (?:the |your )?plan|cheaper|Plus\b|\$8/i);
    expect(dashboard).not.toMatch(/upgrade|downgrade|Plus\b|\$8|next_usd|nearby|ZIP|miles/i);
    // No sentence ends in an exclamation mark (code such as `!pending` and classes such as `!text-accent` are not copy).
    for (const source of [
      setup,
      dashboard,
      read("src/components/gpu/Price.tsx"),
      read("src/components/gpu/Choices.tsx"),
    ])
      expect(source).not.toMatch(/[A-Za-z.…]!(?=["'`\s<])/);
  });

  it("leaves the keyboard to the browser and keeps the Verify button under the code box", () => {
    for (const file of ["Setup", "Dialog", "Host"])
      expect(read("src/components/gpu/" + file + ".tsx"), file).not.toMatch(/keydown|keyup|keypress|onKey/i);
    // The code goes off by itself once complete, and the button stays for a second try.
    expect(signIn).toContain("else if (next !== tried.current) { tried.current = next; void verify(next); }");
    expect(signIn).toMatch(
      /type="submit" disabled=\{busy \|\| !ready \|\| code\.length < 6\} hidden=\{loadFailed\} aria-busy=\{busy\}>/,
    );
  });

  it("has its own events in the email form, next to the PS5 and Pokémon ones", () => {
    const events = [
      "email_viewed",
      "email_ready",
      "email_started",
      "email_submitted",
      "code_requested",
      "code_sent",
      "verify_requested",
      "auth_complete",
    ];
    for (const event of events)
      for (const board of ["gpu", "ps5", "pokemon"])
        expect(signIn, board + "_" + event).toContain('"' + board + "_" + event + '"');
    expect(setup).toMatch(/<EmailSignIn\s+compact\s+gpu\s+cta="Send code"/);
    // A code that is on its way to this setup is not picked up by another form.
    expect(signIn).toContain('p.href === "/gpu?setup=resume"');
    for (const event of ["setup_open", "products_selected", "checkout_start", "plan_selected", "plan_view"])
      expect(setup, event).toContain('track("gpu_' + event + '"');
    expect(read("src/components/gpu/Choices.tsx")).toContain('track("gpu_options_selected"');
    expect(read("src/components/gpu/Price.tsx")).toContain('track("gpu_price_preset"');
    expect(dashboard).toContain('track("gpu_membership_activated"');
  });

  it("opens from a link or from the address, with no ZIP and no store", () => {
    const host = read("src/components/gpu/Host.tsx");
    expect(host).toContain('closest<HTMLAnchorElement>("a[data-gpu-setup]")');
    expect(host).toContain("export function SetupHost({ live = true }: { live?: boolean })");
    expect(host).toContain("<Setup query={modal.query} close={close} />");
    expect(host).not.toMatch(/zip|local|store|area/i);
    expect(setup).toContain("export default function Setup({ query, close }: { query: string; close: () => void })");
  });
});

describe("graphics card setup: the draft", () => {
  const now = Date.UTC(2026, 11, 30, 12);
  it("starts with nothing ticked, every retailer and alert type, and each card's own default limit", () => {
    const d = start("?setup=start", null, now);
    expect(d).toEqual({ r: defaults([]), step: 1, focus: undefined, shop: undefined, method: undefined });
    expect(d.r.shops).toEqual([...sellers]);
    expect(d.r.routes).toEqual([...routes]);
    for (const m of models) {
      expect(d.r.caps[m]).toBe(defaultCap(m));
      expect(d.r.caps[m]).toBe(capAt(m, cards[m].capPercent));
    }
  });

  it("reads the seeds of a setup link: the card is ticked, the rest is kept for the records", () => {
    for (const m of models) {
      const d = start("?setup=start&model=" + m, null, now);
      expect(d.focus).toBe(m);
      expect(d.r.models).toEqual([m]);
      expect(d.step).toBe(1);
    }
    const seeded = start("?setup=start&model=5080&shop=newegg&method=queue&plan=5", null, now);
    expect(seeded.shop).toBe("newegg");
    expect(seeded.method).toBe("queue");
    // A retailer or an alert type in the link narrows nothing.
    expect(seeded.r).toEqual(defaults(["5080"]));
    const odd = start(
      "?setup=start&model=4090&shop=costco&method=pickup&plan=8&store=target-1375&area=55403",
      null,
      now,
    );
    expect(odd).toEqual({ r: defaults([]), step: 1, focus: undefined, shop: undefined, method: undefined });
  });

  it("picks a kept draft up again on resume, for four hours", () => {
    const r: Rules = { ...defaults(["5090", "5070"]), caps: { ...defaults().caps, "5090": 249999 } };
    const kept = pack({ r, step: 3, focus: "5070" }, now);
    expect(start("?setup=resume", kept, now + 60_000)).toEqual({ r, step: 3, focus: "5070" });
    expect(start("?setup=resume", kept, now + draftLife - 1).step).toBe(3);
    // Too old, not asked for, unreadable or not valid: a fresh start.
    const fresh = { r: defaults([]), step: 1, focus: undefined, shop: undefined, method: undefined };
    expect(start("?setup=resume", kept, now + draftLife)).toEqual(fresh);
    expect(start("?setup=start", kept, now)).toEqual(fresh);
    expect(start("?setup=resume", null, now)).toEqual(fresh);
    expect(start("?setup=resume", "{", now)).toEqual(fresh);
    expect(start("?setup=resume", pack({ r: defaults([]), step: 2 }, now), now)).toEqual(fresh);
    expect(start("?setup=resume", pack({ r, step: 4 as 3 }, now), now)).toEqual(fresh);
    const cheap = { ...r, caps: { ...r.caps, "5070": lowestPrice - 1 } };
    expect(start("?setup=resume", pack({ r: cheap, step: 2 }, now), now)).toEqual(fresh);
    // A card the catalog no longer has is not listed first.
    const gone = JSON.stringify({ at: now, r, step: 2, focus: "4090" });
    expect(start("?setup=resume", gone, now)).toEqual({ r, step: 2, focus: undefined });
    expect(setup).toContain("sessionStorage.setItem(draftKey, pack({ r, step, focus: init.focus }));");
    expect(setup).toContain("const [init] = useState(() => start(query, kept()));");
  });
});

describe("graphics card setup: what is sent", () => {
  it("sends every retailer and alert type whatever the draft carried", () => {
    for (const chosen of picks) {
      const narrow: Rules = { ...defaults(chosen), shops: ["amazon"], routes: ["queue"] };
      const sent = setupRules(narrow);
      expect(sent.shops, chosen.join()).toEqual([...sellers]);
      expect(sent.routes).toEqual(["shipping", "queue"]);
      expect(sent.models).toEqual(chosen);
      expect(sent.caps).toEqual(narrow.caps);
      expect(validRules(sent)).toBe(true);
      expect(matchesPlan(sent, 5)).toBe(true);
      expect(normalizeRules(sent).models).toEqual(models.filter((m) => chosen.includes(m)));
    }
    expect(sellers).toHaveLength(6);
    // Nothing ticked is never sent.
    expect(matchesPlan(setupRules(defaults([])), 5)).toBe(false);
  });

  it("lets a member narrow retailers and alert types, with shipping kept on", () => {
    expect(optionError(defaults(["5090"]))).toBe("");
    expect(optionError(defaults([]))).toBe("Select at least one card.");
    expect(optionError({ ...defaults(["5090"]), shops: [] })).toBe("Choose an alert type and a retailer.");
    expect(optionError({ ...defaults(["5090"]), routes: [] })).toBe("Choose an alert type and a retailer.");
    expect(optionError({ ...defaults(["5090"]), routes: ["queue"] })).toBe("Keep shipping alerts on.");
    expect(optionError({ ...defaults(["5090"]), shops: ["newegg"] })).toBe("Choose Best Buy for online queue alerts.");
    const narrow: Rules = { ...defaults(["5090", "5080"]), shops: ["newegg", "amazon"], routes: ["shipping"] };
    expect(optionError(narrow)).toBe("");
    expect(matchesPlan(normalizeRules(narrow), 5)).toBe(true);
    // Whatever the editor accepts, the route accepts.
    for (const shops of [[...sellers], ["best-buy"], ["zotac-store", "asus-store"]] as Rules["shops"][])
      for (const use of [["shipping"], ["shipping", "queue"]] as Rules["routes"][]) {
        const r = { ...defaults(["5070"]), shops, routes: use };
        if (!optionError(r)) expect(matchesPlan(normalizeRules(r), 5), shops + " " + use).toBe(true);
      }
    expect(
      limitNames({ ...defaults(["5090", "5080", "5070"]), caps: { "5090": anyPrice, "5080": 123456, "5070": 54900 } }),
    ).toBe("any,custom,0");
  });

  it("draws the member's editor with the cards, then the price limit, alert types and retailers", () => {
    const products = renderToStaticMarkup(h(Products, { r: defaults(["5080"]), set }));
    expect(products.match(/aria-pressed="true"/g)).toHaveLength(1);
    for (const m of models) {
      expect(products).toContain(cards[m].name);
      expect(products).toContain(cards[m].memory);
      expect(products).toContain("/gpu/" + cards[m].slug + ".webp");
    }
    expect(products).toContain("$1,999.00");
    const options = renderToStaticMarkup(h(Choices, { r: defaults(["5080"]), set }));
    const at = ["Price limit", "Alert types", "Retailers"].map((t) => options.indexOf(">" + t + "<"));
    expect(at.every((n, i) => n > (at[i - 1] ?? -1))).toBe(true);
    for (const text of [
      "Shipping",
      "Online queue",
      "Best Buy",
      "Newegg",
      "Amazon",
      "Walmart",
      "ASUS Store",
      "Zotac Store",
    ])
      expect(options, text).toContain(text);
  });
});

describe("graphics card price limit", () => {
  it("offers five limits per card that the rules accept, the default among them", () => {
    expect(presets("5090").map((p) => p.label)).toEqual(["MSRP", "+100%", "+150%", "+200%", "Any"]);
    for (const m of ["5080", "5070"] as const)
      expect(presets(m).map((p) => p.label)).toEqual(["MSRP", "+50%", "+75%", "+100%", "Any"]);
    for (const m of models) {
      expect(presets(m)).toHaveLength(5);
      for (const { percent } of presets(m)) {
        const caps = { ...defaults().caps, [m]: capAt(m, percent) };
        expect(validRules({ ...defaults([m]), caps }), m + percent).toBe(true);
        expect(percentOf(m, caps[m]), m + percent).toBe(percent);
      }
      expect(presets(m).map((p) => capAt(m, p.percent))).toContain(defaultCap(m));
      // The slider reaches the card's own top limit.
      expect(sliderTop(m)).toBe(m === "5090" ? 200 : 100);
      expect(sliderTop(m)).toBeGreaterThanOrEqual(cards[m].capPercent);
    }
    expect(capAt("5090", 0)).toBe(cards["5090"].msrp);
    expect(capAt("5090", 200)).toBe(599700);
    expect(capAt("5080", 100)).toBe(199800);
    expect(capAt("5070", 75)).toBe(96075);
    expect(capAt("5070", null)).toBe(anyPrice);
    expect(capLabel(anyPrice)).toBe("Any price");
    expect(capLabel(599700)).toBe("$5,997.00");
    expect(ceiling(599700)).toBe("Up to $5,997.00");
    expect(ceiling(anyPrice)).toBe("Any price");
    expect(capText(anyPrice)).toBe("");
    expect(capText(96075)).toBe("960.75");
    // An amount typed by hand is never rounded to a percent.
    expect(percentOf("5090", 250000)).toBeUndefined();
    expect(percentOf("5070", 54899)).toBeUndefined();
  });

  it("reads a typed amount, and an empty box as any price", () => {
    expect(parseCap("")).toBe(anyPrice);
    expect(parseCap(" 2499.99 ")).toBe(249999);
    expect(parseCap("300")).toBe(lowestPrice);
    expect(parseCap("549.")).toBe(54900);
    expect(parseCap("19999.99")).toBe(anyPrice - 1);
    for (const bad of ["299.99", "20000", "123456", "2,499", "abc", "-700", "700.999", "1e3", "$700"])
      expect(parseCap(bad), bad).toBeNull();
    expect(invalidPrice(["5090", "5070"], { "5070": "95" })).toBe(true);
    expect(invalidPrice(["5090"], { "5070": "95" })).toBe(false);
    expect(invalidPrice(["5090", "5070"], { "5070": "", "5090": "2500" })).toBe(false);
  });

  it("draws one limit per picked card, with that card's own five choices", () => {
    const many = renderToStaticMarkup(h(PriceLimit, { r: defaults(["5070", "5090"]), set }));
    expect(many).toContain('aria-label="Price limit for RTX 5090"');
    expect(many).toContain('aria-label="Price limit for RTX 5070"');
    expect(many).not.toContain("RTX 5080");
    expect(many.indexOf("RTX 5090")).toBeLessThan(many.indexOf("RTX 5070"));
    // Ten choices, and each card's default is the one pressed.
    expect(many.match(/aria-pressed="(?:true|false)"/g)).toHaveLength(10);
    expect(many.match(/aria-pressed="true"/g)).toHaveLength(2);
    for (const text of [
      "+150%",
      "+200%",
      "+50%",
      "+75%",
      "Up to $5,997.00",
      "Up to $960.75",
      "MSRP $1,999.00",
      "MSRP $549.00",
    ])
      expect(many, text).toContain(text);
    expect(many).toContain("Alerts at or under this price");
    expect(many).toContain("Before tax &amp; shipping");
    // The exact price stays folded until it is asked for.
    expect(many).not.toContain("Max price");
    expect(many.match(/aria-expanded="false"/g)).toHaveLength(2);

    const one = renderToStaticMarkup(h(PriceLimit, { r: defaults(["5080"]), set }));
    expect(one.match(/aria-pressed="(?:true|false)"/g)).toHaveLength(5);
    expect(one).toContain("Up to $1,998.00");
    expect(one).toContain("Customize");

    const any = { ...defaults(["5080"]), caps: { ...defaults().caps, "5080": anyPrice } };
    const anyMarkup = renderToStaticMarkup(h(PriceLimit, { r: any, set }));
    expect(anyMarkup).toContain("Any price");
    expect(anyMarkup).toMatch(/aria-pressed="true" aria-label="Any price"/);

    const typed = { ...defaults(["5080"]), caps: { ...defaults().caps, "5080": 123456 } };
    const typedMarkup = renderToStaticMarkup(h(PriceLimit, { r: typed, set }));
    expect(typedMarkup).toContain("Up to $1,234.56");
    expect(typedMarkup).toContain("Custom<");
    expect(typedMarkup).not.toMatch(/aria-pressed="true"/);

    // A price that needs correcting opens its own box and says what is accepted.
    const wrong = renderToStaticMarkup(h(PriceLimit, { r: defaults(["5080", "5070"]), set, edits: { "5070": "95" } }));
    expect(wrong).toContain("Check price");
    expect(wrong).toContain("Use $300.00 to $19999.99.");
    expect(wrong.match(/aria-invalid="true"/g)).toHaveLength(1);
    expect(wrong.match(/aria-expanded="true"/g)).toHaveLength(1);
    expect(wrong).toContain('max="100"');
  });
});

describe("My graphics card alerts", () => {
  it("keeps email on with no switch: Phone Push is the only one", () => {
    expect(dashboard.match(/role="switch"/g)).toHaveLength(1);
    expect(dashboard).toContain('aria-label="Graphics card Phone Push alerts"');
    expect(dashboard).not.toContain('channel: "email"');
    // The saved flag arrives with the settings and is never read: the row says On whatever it holds.
    expect(dashboard).not.toMatch(/settings\??\.email_on|aria-label="Email alerts"/);
    expect(dashboard).toContain(
      '<span className="rounded-full bg-ok/10 px-2.5 py-1 text-xs font-medium text-ok">On</span>',
    );
    expect(read("src/app/api/gpu/route.ts")).toContain(
      "update gpu_settings set email_on=true,updated_at=now() where user_id=${user.id} and not email_on",
    );
  });

  it("saves each pick at once, tests both channels, and has cancel and resume as its only plan actions", () => {
    // No save button: the picks go out by themselves, one request at a time (lib/autosave).
    expect(dashboard).toContain("useAutosave<Rules>(");
    expect(dashboard).toContain('await post({ action: "save", rules: normalizeRules(value) }, "", undefined, true);');
    expect(dashboard).not.toMatch(/SaveBar|submit\("save"/);
    // The setup's own events stay the setup's: an edit here is not counted as a setup step.
    expect(dashboard).not.toMatch(/trackOptions|gpu_options_selected|gpu_products_selected/);
    expect(dashboard).toContain('submit("email-test", {}, "Test email sent.")');
    // The two switches flip at once and go back if the request fails.
    expect(dashboard).toContain('toggle("pause", !paused)');
    expect(dashboard).toContain('toggle("push", !pushOn)');
    expect(dashboard).toContain('submit("notify", { channel, enabled })');
    expect(dashboard).toContain('submit("portal")');
    expect(dashboard).toContain('type Change = "cancel" | "resume";');
    expect(dashboard).toContain('usePush(publicKey, "gpu")');
    // A typed price that the rules would refuse is not sent.
    expect(dashboard).toContain("invalidPrice(rules.models, edits)");
    // Coming back from Stripe: confirm, then the page reads the plan again.
    expect(dashboard).toContain('(await post({ action: "confirm" })).active');
    expect(dashboard).toContain('window.history.replaceState(null, "", gpuAccount);');
    const page = read("src/app/account/gpu/page.tsx");
    expect(page).toContain(
      'redirect("/?signin=1&next=" + encodeURIComponent(gpuAccount + (q.paid === "1" ? "?paid=1" : "")))',
    );
    expect(page).toContain('paid={q.paid === "1"}');
    expect(page).toContain('<SignOutButton destination="/gpu" />');
  });

  it("tests Phone Push on this device and opens the dashboard from the test", () => {
    // Written in the route: the shared payload file also ships to the poller hosts and stays as it was.
    expect(read("src/app/api/push/test/route.ts")).toContain(
      '{ ...base, title: "RestockWire · Graphics card test", url: "/account/gpu#notifications", tag: "gpu-test" }',
    );
    expect(read("src/lib/push/payload.ts")).not.toMatch(/gpu/i);
    // The test opens the notifications row: the row carries the id the link ends in.
    expect(dashboard).toMatch(/<Section\s+id="notifications"\s+group=\{DASHBOARD_GROUP\}/);
    // The other boards' tests are as they were.
    expect(testPayload({ ps5: true }).url).toBe("/account/ps5#notifications");
    expect(testPayload({ ps5: true }).tag).toBe("ps5-test");
    expect(testPayload({ pokemon: true }).tag).toBe("pk-test");
    expect(testPayload().tag).toBe("test");
    const route = read("src/app/api/push/test/route.ts");
    expect(route).toContain('const gpu = body?.testFor === "gpu";');
    expect(route).toContain("const scoped = pokemon || ps5 || gpu || gold;");
    expect(read("src/components/push/usePush.ts")).toContain('testFor?: "pokemon" | "ps5" | "gpu"');
  });

  it("is where the account hub sends a member with only a graphics card plan", () => {
    const hub = read("src/app/account/page.tsx");
    const ps5 = hub.indexOf('redirect("/account/ps5")');
    const gpu = hub.indexOf('redirect("/account/gpu")');
    expect(ps5).toBeGreaterThan(-1);
    expect(gpu).toBeGreaterThan(ps5);
    expect(gpu).toBeLessThan(hub.indexOf('redirect("/account/pokemon")'));
    expect(hub).toContain('await import("@/lib/gpu/store")');
  });
});

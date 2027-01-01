// The gold set-alert flow, My gold alerts and the places the section is wired into: what a member sees and what
// the owner ruled out. The dashboard is rendered; the client-only setup and the routes are read as source.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/image", () => ({ default: (p: { alt: string; src: string }) => h("img", { alt: p.alt, src: p.src }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, replace() {} }) }));
vi.mock("@/components/ui/PendingLink", () => ({ PendingLink: (props: Record<string, unknown>) => h("a", props) }));
vi.mock("@/components/push/PhonePushSetup", () => ({ PhonePushSetup: () => h("button", null, "Settings") }));
vi.mock("@/components/push/usePush", () => ({
  IOS_TEST_DELAY_SEC: 10,
  usePush: () => ({ status: "off", busy: false, error: "", notice: "", sendTest() {} }),
}));

import { Dashboard } from "@/components/gold/Dashboard";
import { fastChecksTag, groups } from "@/lib/gold/catalog";
import { inGroup } from "@/lib/gold/listings";
import { goldInsightsFrom, ready } from "@/lib/gold/memberRestocks";
import { defaults } from "@/lib/gold/rules";
import { reading, type Reading } from "@/lib/gold/signals";
import { carried, publicReading } from "@/lib/gold/store";
import { boardForPath, boards } from "@/lib/liveBoards";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const rendered = (html: string) =>
  [...html.matchAll(/<section id="([^"]+)" data-open="(true|false)"/g)].map((m) => [m[1], m[2] === "true"] as const);
/** A button a member would press to keep or to drop their picks. "Saved" in the sum line is not one. */
const saveButton = /<button[^>]*>(?:Save\b[^<]*|Discard|Undo)</;
const active = { usd: 10 as const, active: true, status: "active", renewal: "Feb 1, 2027", canceling: false };
const base = { "oz-bars:1-oz": 456399, "small-bars:5-g": 79999, "small-bars:25-g": 374999 };
const T = Date.UTC(2027, 0, 10, 15);

describe("My gold alerts", () => {
  const html = renderToStaticMarkup(
    h(Dashboard, {
      paid: false,
      plan: active,
      settings: { rules: defaults(["oz-bars", "small-bars"]), email_on: true, push_on: false, paused: false },
      email: "member@example.com",
      publicKey: "",
      base,
    }),
  );
  it("is six folded rows, saved as picked: no save bar, no dialog, no other plan", () => {
    expect(rendered(html)).toEqual(
      ["notifications", "groups", "price", "retailers", "types", "plan"].map((id) => [id, false]),
    );
    expect(html).toContain("2 groups × Costco");
    expect(html).not.toContain("dash-save");
    expect(html).not.toMatch(saveButton);
    expect(html).toMatch(/data-tone="ok">Saved</);
    expect(html).not.toMatch(/Upgrade|Plus\b|ZIP|Nearby|<dialog/);
    const src = read("src/components/gold/Dashboard.tsx");
    expect(src).toContain("useAutosave");
    expect(src).not.toMatch(/SaveBar|onDiscard|<Sheet\b/);
  });
  it("lists every group, with its limit in dollars for a named weight", () => {
    const picks = html.slice(html.indexOf('<section id="groups"'), html.indexOf('<section id="price"'));
    for (const name of ["1 oz gold bars", "Small gold bars", "Large gold bars", "Gold coins"]) expect(picks).toContain(name);
    expect(picks.match(/aria-pressed="true"/g)).toHaveLength(2);
    const limits = html.slice(html.indexOf('<section id="price"'), html.indexOf('<section id="retailers"'));
    expect(limits).toContain("1 oz up to $4,792.19");
    expect(limits).toContain("5 g up to $839.99");
    expect(limits).not.toContain("Large gold bars");
  });
  it("shows the one retailer and the one alert type the section has, always on, and nothing about warehouses", () => {
    const shops = html.slice(html.indexOf('<section id="retailers"'), html.indexOf('<section id="types"'));
    const types = html.slice(html.indexOf('<section id="types"'), html.indexOf('<section id="plan"'));
    expect(shops).toContain("<span>Costco</span>");
    expect(shops.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(types).toContain("<span>Online delivery from Costco.com</span>");
    expect(types.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(shops + types).not.toMatch(/aria-pressed="false"/);
    expect(html).not.toMatch(/warehouse|near you|pickup|in-store/i);
  });
  it("keeps email on for every member: the switch a member has is push", () => {
    const row = html.slice(html.indexOf('<section id="notifications"'), html.indexOf('<section id="groups"'));
    expect(row).toContain("Email on");
    expect(row).not.toMatch(/Turn off email|Email off|Pause email/i);
  });
  it("stands in for the whole dashboard while a payment syncs, after a plan ended and before one exists", () => {
    const settings = { rules: defaults(["coins"]), email_on: true, push_on: false, paused: false };
    const props = { settings, email: "member@example.com", publicKey: "" };
    expect(renderToStaticMarkup(h(Dashboard, { ...props, paid: true, plan: undefined }))).toContain("Confirming your plan…");
    const fresh = renderToStaticMarkup(h(Dashboard, { ...props, paid: false, plan: undefined }));
    expect(fresh).toContain("Choose your gold");
    expect(rendered(fresh)).toEqual([]);
    const ended = renderToStaticMarkup(h(Dashboard, { ...props, paid: false, plan: { ...active, active: false, status: "canceled" } }));
    expect(ended).toContain("Your plan ended");
  });
  it("puts the restock rows and Delete account after the dashboard's own rows", () => {
    const page = read("src/app/account/gold/page.tsx");
    const order = ["<SignOutButton ", "<Dashboard", "<MemberRestocks ", "<DeleteAccountSection"].map((s) => page.indexOf(s));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The lowest prices only put dollars on a limit: the page loads without them.
    expect(page).toMatch(/national\(\)\s*\.then\(\(view\) => view\.base\)\s*\.catch\(\(\) => \(\{\}\)\)/);
  });
});

describe("the gold set-alert flow", () => {
  const setup = read("src/components/gold/Setup.tsx");
  it("is three short steps: groups, the price limit alone, then one confirm card with the email", () => {
    expect(setup).toContain("<PriceLimit r={r} set={set} base={base} />");
    expect(setup).not.toMatch(/<Retailers|<AlertTypes|from "\.\/Choices"/);
    expect(setup).toContain("<EmailSignIn");
    expect(setup).toMatch(/<EmailSignIn\s+compact\s+gold\b/);
    expect(setup).toContain("Instant push alerts");
    expect(setup).toContain("fastChecksTag");
    expect(fastChecksTag).toBe("Checks as fast as 5s");
    expect(setup).not.toMatch(/downgrade|lower (?:your |the )?plan|cheaper plan|switch back|fastest/i);
  });
  it("never waits for the poller: prices only add dollars, and checkout reads no stock", () => {
    // The live prices arrive on their own and a failure is dropped.
    expect(setup).toMatch(/fetch\("\/api\/gold\/live", \{ signal: c\.signal \}\)[^]*?\.catch\(\(\) => \{\}\);/);
    expect(setup).not.toMatch(/disabled=\{[^}]*base/);
    for (const p of ["src/app/api/gold/route.ts", "src/lib/gold/billing.ts"]) {
      const src = read(p);
      expect(src, p).not.toMatch(/gold\/snapshot|gold\/publicCache|gold_live|gold_public|latestChecks|publicChecks/);
    }
    expect(read("src/app/api/gold/route.ts")).toContain("usd: z.literal(10)");
    expect(read("src/app/api/gold/live/route.ts")).toContain(".catch(() => ({ time: Date.now(), data: [], base: {} }))");
  });
  it("opens from every gold page and resumes after the emailed code", () => {
    expect(read("src/components/gold/Host.tsx")).toContain("a[data-gold-setup]");
    expect(read("src/components/gold/Bits.tsx")).toContain("data-gold-setup");
    expect(read("src/components/site/SetupBar.tsx")).toContain('"main a[data-gold-setup]"');
    expect(read("src/components/alerts/EmailSignIn.tsx")).toContain('"/gold?setup=resume"');
  });
});

describe("where the section is wired in", () => {
  it("has its own board, account page, search and sign-in destination", () => {
    expect(boards.gold).toEqual({ label: "Gold Live", live: "/gold", account: "/account/gold", pricing: "/gold/pricing" });
    for (const path of ["/gold", "/gold/us/types/coins", "/account/gold"]) expect(boardForPath(path)).toBe("gold");
    expect(boardForPath("/goldfish")).not.toBe("gold");
    expect(read("src/proxy.ts")).toContain('path === "/account/gold"');
    expect(read("src/components/site/SiteSearch.tsx")).toContain('board === "gold" && !account');
    expect(read("src/components/site/Footer.tsx")).toContain('href="/gold/help"');
  });
  it("routes its own Stripe tag, is deleted with the account, and tests push under its own name", () => {
    const hook = read("src/app/api/stripe/webhook/route.ts");
    expect(hook).toContain("tag !== goldApp");
    expect(hook).toContain("await goldWebhook(event);");
    const gone = read("src/lib/account/delete.ts");
    expect(gone).toContain("from gold_checkouts p where user_id=");
    expect(gone).toContain("from gold_subscriptions where user_id=");
    const test = read("src/app/api/push/test/route.ts");
    expect(test).toContain('title: "RestockWire · Costco gold test", url: "/account/gold#notifications", tag: "gold-test"');
    expect(read("src/app/account/page.tsx")).toContain('redirect("/account/gold")');
  });
  it("is in the sitemap index, robots, the search consoles' feed lists and both text files", () => {
    for (const p of ["src/app/robots.ts", "src/lib/gsc.ts", "scripts/indexnow.mjs", "scripts/ops/bing-daily.mjs", "scripts/ops/pokemon-index.mjs"])
      expect(read(p), p).toContain("sitemap-gold.xml");
    for (const p of ["src/app/llms.txt/route.ts", "src/app/llms-full.txt/route.ts"]) expect(read(p), p).toContain("goldLinks(");
    expect(read("src/app/sitemap.ts")).toContain("goldPages.map((page) => page.path)");
  });
  it("keeps Costco's client settings out of the repository", () => {
    const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
    for (const p of ["poller/gold.ts", "poller/goldSource.ts", "scripts/ops/gold-catalog.mjs", "src/lib/gold/signals.ts", "src/lib/gold/listings.json"])
      expect(read(p), p).not.toMatch(uuid);
    expect(read("poller/gold.ts")).toContain("process.env.COSTCO_ONLINE_CLIENT");
  });
});

describe("a gold member's restock rows", () => {
  const oz = inGroup("oz-bars")[0],
    coin = inGroup("coins")[0];
  const at = (l: typeof oz, n: number, state: Reading["state"], price = 456399) => reading(l, T + n * 1000, state, price);
  it("count a return in a picked group, never a first reading in stock, and never another group", () => {
    const rules = defaults(["oz-bars"]);
    const none = goldInsightsFrom(rules, [], T);
    expect(none.shapes).toEqual([]);
    expect(none.since).toBeNull();
    expect(none.guides).toHaveLength(1);
    expect(none.guides[0].steps).toBe(ready);
    expect(ready).toHaveLength(3);
    for (const step of ready) expect(step.title.length).toBeLessThanOrEqual(34);
    expect(goldInsightsFrom(rules, [at(oz, 0, "available")], T).shapes).toEqual([]);
    const burst = Array.from({ length: 6 }, (_, i) => [
      at(oz, i * 600, "sold-out"),
      at(oz, i * 600 + 60, "available"),
      at(oz, i * 600 + 118, "sold-out"),
    ]).flat();
    expect(goldInsightsFrom(rules, burst, T).shapes.map((s) => [s.shop, s.own])).toEqual([["costco", 6]]);
    expect(goldInsightsFrom(defaults(["coins"]), burst, T).shapes).toEqual([]);
    const coins = burst.map((r) => ({ ...r, key: coin.key }));
    expect(goldInsightsFrom(defaults(["coins"]), coins, T).shapes.map((s) => s.own)).toEqual([6]);
    expect(groups).toHaveLength(4);
  });
});

describe("what a gold page shows once a reading is old", () => {
  const l = inGroup("oz-bars")[0];
  const now = T,
    day = 86400_000;
  const r = (state: Reading["state"], age: number, hot = false): Reading => ({ ...reading(l, now - age, state, 456399), hot });
  it("keeps a current reading as it is", () => {
    expect(publicReading(r("sold-out", 10 * 60_000, true), now)).toEqual(r("sold-out", 10 * 60_000, true));
    expect(publicReading(r("available", 10 * 60_000, true), now)?.observed).toBe(now - 10 * 60_000);
    expect(publicReading(r("sold-out", 50 * 60_000), now)?.observed).toBe(now - 50 * 60_000);
  });
  it("carries a sold-out or dropped state for a week with no check time and no price", () => {
    for (const shown of [
      publicReading(r("sold-out", 20 * 60_000, true), now),
      publicReading(r("sold-out", 2 * day), now),
      publicReading(r("unavailable", 3 * day), now),
    ]) {
      expect(shown).toBeDefined();
      expect(carried(shown!)).toBe(true);
      expect(shown).toMatchObject({ observed: 0, price: null });
    }
  });
  it("never carries stock, an unread listing or a state older than a week", () => {
    expect(publicReading(r("available", 20 * 60_000, true), now)).toBeUndefined();
    expect(publicReading(r("available", 60 * 60_000), now)).toBeUndefined();
    expect(publicReading(r("unknown", 1000, true), now)).toBeUndefined();
    expect(publicReading(r("sold-out", 8 * day), now)).toBeUndefined();
  });
});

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

import { PokemonEditor } from "@/app/account/pokemon/PokemonEditor";
import { Dashboard as GpuDashboard } from "@/components/gpu/Dashboard";
import { Dashboard as Ps5Dashboard } from "@/components/ps5/Dashboard";
import {
  AlertTypes as Ps5Types,
  Retailers as Ps5Retailers,
  withCostco,
  withRetailer,
  withRoute,
} from "@/components/ps5/Choices";
import { withRetailer as gpuWithRetailer, withRoute as gpuWithRoute } from "@/components/gpu/Choices";
import { SaveAlert, SavePill, SumBanner, type Saving } from "@/components/account/DashKit";
import { DASHBOARD_GROUP } from "@/lib/dashboard";
import { sellers as gpuSellers, shopNames as gpuShopNames } from "@/lib/gpu/catalog";
import { defaults as gpuDefaults } from "@/lib/gpu/rules";
import { alertRoutes } from "@/lib/pokemon/alertRoutes";
import { monitoredShops, plans, products } from "@/lib/pokemon/catalog";
import { editorChoices } from "@/lib/pokemon/ordering";
import { sellers as ps5Sellers, shopNames as ps5ShopNames } from "@/lib/ps5/catalog";
import { defaults as ps5Defaults } from "@/lib/ps5/rules";

/**
 * The three member dashboards (My PS5 alerts, My graphics card alerts, My Pokémon alerts) are laid out like the
 * account dashboard (owner, 2027-01-01): a sum line, then one accordion of folded rows, each about one thing, in
 * one order. Nothing opens a dialog. There is no save bar and no save button (owner, 2027-01-01): a pick is saved
 * the moment it is made, and the Retailers and Alert types rows list everything the section has, whatever is
 * picked. A module added later as a plain card, an editor moved back into a sheet, a save button, or a row that
 * hides a retailer again would break that quietly. These checks name every row.
 */
/** A button a member would press to keep or to drop their picks. "Saved" in the sum line is not one. */
const saveButton = /<button[^>]*>(?:Save\b[^<]*|Discard|Undo)</;
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
/** The opening tag of each <Section> in a source, in order. */
const sections = (src: string) => [...src.matchAll(/<Section\b[^]*?(?<!=)>\n/g)].map((m) => m[0]);
const idOf = (tag: string) => tag.match(/\bid="([^"]+)"/)?.[1] ?? "";
/** The row ids of rendered markup, in order, with whether each is open. */
const rendered = (html: string) =>
  [...html.matchAll(/<section id="([^"]+)" data-open="(true|false)"/g)].map((m) => [m[1], m[2] === "true"] as const);

const ps5 = read("src/components/ps5/Dashboard.tsx");
const gpu = read("src/components/gpu/Dashboard.tsx");
const gold = read("src/components/gold/Dashboard.tsx");
const editor = read("src/app/account/pokemon/PokemonEditor.tsx");
const notifications = read("src/app/account/pokemon/PokemonNotifications.tsx");
const active = { active: true, status: "active", renewal: "Jan 28, 2027", canceling: false };

describe("the rows of each dashboard, in the source", () => {
  it("PS5 and graphics cards: one group, every row folded, each with its picture, in the agreed order", () => {
    expect(DASHBOARD_GROUP).toBe("account");
    for (const [name, src, order] of [
      ["ps5", ps5, ["notifications", "consoles", "price", "retailers", "types", "stores", "plan"]],
      ["gpu", gpu, ["notifications", "cards", "price", "retailers", "types", "plan"]],
      ["gold", gold, ["notifications", "groups", "price", "retailers", "types", "plan"]],
    ] as const) {
      const tags = sections(src);
      expect(tags.map(idOf), name).toEqual(order);
      for (const tag of tags) {
        expect(tag, name + " " + idOf(tag)).toContain("group={DASHBOARD_GROUP}");
        expect(tag, name + " " + idOf(tag)).toContain("defaultOpen={false}");
        expect(tag, name + " " + idOf(tag)).toMatch(/icon=\{<\w+Icon \/>\}/);
      }
      // The sum line sits above the first row and says how the last pick was saved. No save bar anywhere.
      expect(src.indexOf("<SumBanner"), name).toBeGreaterThan(-1);
      expect(src.indexOf("<SumBanner"), name).toBeLessThan(src.indexOf("<Section"));
      expect(src, name).not.toMatch(/SaveBar|DraftState|onDiscard|discardLabel/);
      expect(src, name).toContain("useAutosave<Rules>(");
      expect(src, name).toContain("<SavePill {...saving} />");
      expect(src, name).toContain("<SaveAlert {...saving} />");
    }
  });

  it("PS5 and graphics cards: no dialog and no always-open card left", () => {
    for (const src of [ps5, gpu, gold]) {
      expect(src).not.toMatch(/<Sheet\b|from "\.\/Dialog"|<dialog\b/);
      expect(src).not.toMatch(/<section className="ps-panel/);
      // The two panels that stand in for the whole dashboard (payment syncing, plan ended) are all that is left.
      expect(src.match(/className="ps-panel ps-empty"/g)).toHaveLength(2);
    }
  });

  it("Pokémon: the same rows, with the plan opening only when a link asks for it or billing needs a look", () => {
    const block = editor.slice(editor.indexOf("  if (rows) {"), editor.indexOf("  return (\n    <>\n      {topEl}"));
    const tags = sections(block);
    expect(tags.map(idOf)).toEqual(["products", "price", "retailers", "pokemon-preferences", "stores", "plan"]);
    for (const tag of tags) {
      expect(tag, idOf(tag)).toContain("group={DASHBOARD_GROUP}");
      expect(tag, idOf(tag)).toMatch(/icon=\{<\w+Icon \/>\}/);
      expect(tag, idOf(tag)).toContain(idOf(tag) === "plan" ? "defaultOpen={!limit || !!plan}" : "defaultOpen={false}");
    }
    expect(block.indexOf("<SumBanner")).toBeLessThan(block.indexOf("{lead}"));
    expect(block.indexOf("{lead}")).toBeLessThan(block.indexOf('<Section id="products"'));
    expect(block).not.toMatch(/SaveBar|onDiscard|discardLabel/);
    expect(editor).toContain("useAutosave<Held>(");
    expect(block).toContain("<SavePill {...saving} />");
    expect(block).toContain("<SaveAlert {...saving} />");
    // The in-store row is there for every member, not only where a picked product has store reports.
    expect(block).not.toContain("storesRow");
    // Each aspect row shows one part of the preferences.
    for (const part of ["retailers", "types", "stores"])
      expect(block).toContain(`<AlertPreferences {...preferences} part="${part}" />`);
    // The notifications row: the id the emails and the push test link to.
    const row = sections(notifications);
    expect(row.map(idOf)).toEqual(["pokemon-notifications"]);
    expect(row[0]).toContain("group={DASHBOARD_GROUP}");
    expect(row[0]).toContain("defaultOpen={false}");
    expect(notifications).not.toMatch(/<section\b/);
  });

  it("PS5 and graphics cards: Sign out keeps its width beside a long title on a phone", () => {
    // "My graphics card alerts" wraps at 375 px; the button beside it must not wrap into two lines with it.
    expect(read("src/components/ps5/ps5.css")).toMatch(
      /\.ps-account > \.ps-between:first-child > button \{\s*flex-shrink: 0;\s*white-space: nowrap;\s*\}/,
    );
  });

  it("the pages put the restock rows and Delete account after the dashboard's own rows", () => {
    for (const p of ["src/app/account/ps5/page.tsx", "src/app/account/gpu/page.tsx", "src/app/account/gold/page.tsx"]) {
      const page = read(p);
      const order = ["<SignOutButton ", "<Dashboard", "<MemberRestocks ", "<DeleteAccountSection"].map((s) =>
        page.indexOf(s),
      );
      expect(
        order.every((i) => i > -1),
        p,
      ).toBe(true);
      expect(
        [...order].sort((a, b) => a - b),
        p,
      ).toEqual(order);
      // The member's email under the title, as on the Pokémon page.
      expect(page, p).toContain('<p className="ps-small truncate">{user.email}</p>');
    }
    const page = read("src/app/account/pokemon/page.tsx");
    const order = [
      "<PokemonEditor\n            rows\n            lead={",
      "<MemberRestocks ",
      '<Section id="help" group={DASHBOARD_GROUP}',
      "<DeleteAccountSection ",
    ].map((s) => page.indexOf(s));
    expect(order.every((i) => i > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(page).not.toMatch(/<details|<section className="pane/);
    expect(
      page.slice(page.indexOf('<Section id="help"'), page.indexOf("<nav", page.indexOf('<Section id="help"'))),
    ).toContain("defaultOpen={false}");
  });
});

describe("the dashboards as a member gets them", () => {
  it("PS5 Standard: seven folded rows, the figures above them, no save bar and no save button", () => {
    const html = renderToStaticMarkup(
      h(Ps5Dashboard, {
        paid: false,
        plan: { ...active, usd: 5, next: null },
        settings: { rules: ps5Defaults(["disc"]), email_on: true, push_on: false, paused: false },
        local: [],
        email: "member@example.com",
        publicKey: "",
      }),
    );
    expect(rendered(html)).toEqual(
      ["notifications", "consoles", "price", "retailers", "types", "stores", "plan"].map((id) => [id, false]),
    );
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(7);
    expect(html).toContain("1 console × 6 retailers");
    expect(html).toMatch(/data-tone="ok">Saved</);
    expect(html).toContain("Email on");
    expect(html).toContain("Push off");
    expect(html).not.toContain("dash-save");
    expect(html).not.toMatch(saveButton);
    expect(html).not.toMatch(/<dialog/);
    // A Standard member's stores row is the way to Plus, as the old panel's button was.
    expect(html).toContain("Upgrade to Plus");
    expect(html).not.toContain("ZIP code");
  });

  it("PS5: one console picked, and every retailer and every alert type is still there", () => {
    const member = (usd: 5 | 8) =>
      renderToStaticMarkup(
        h(Ps5Dashboard, {
          paid: false,
          plan: { ...active, usd, next: null },
          settings: { rules: ps5Defaults(["disc"]), email_on: true, push_on: false, paused: false },
          local: [],
          email: "member@example.com",
          publicKey: "",
        }),
      );
    for (const usd of [5, 8] as const) {
      const html = member(usd);
      const shops = html.slice(html.indexOf('<section id="retailers"'), html.indexOf('<section id="types"'));
      const types = html.slice(html.indexOf('<section id="types"'), html.indexOf('<section id="stores"'));
      expect(ps5Sellers).toHaveLength(7);
      for (const s of ps5Sellers) expect(shops, usd + " " + s).toContain("<span>" + ps5ShopNames[s] + "</span>");
      expect(shops.match(/aria-pressed=/g), String(usd)).toHaveLength(7);
      for (const label of ["Shipping", "Online queue", "Store pickup", "In-store"])
        expect(types, usd + " " + label).toContain("<span>" + label + "</span>");
      expect(types.match(/aria-pressed=/g), String(usd)).toHaveLength(4);
      // Nothing is switched off or greyed: what needs Plus says so, and the tap leads to the stores row.
      expect(shops + types).not.toMatch(/disabled=""|aria-disabled/);
      expect((shops + types).match(/class="ps-plus"/g) ?? [], String(usd)).toHaveLength(usd === 5 ? 3 : 0);
      expect(html).not.toMatch(saveButton);
      // The stores row is always there.
      expect(html).toContain('<section id="stores"');
    }
  });

  it("PS5 Plus: the stores row holds the ZIP and the saved stores", () => {
    const html = renderToStaticMarkup(
      h(Ps5Dashboard, {
        paid: false,
        plan: { ...active, usd: 8, next: null },
        settings: {
          rules: {
            ...ps5Defaults(["disc", "pro"]),
            routes: ["shipping", "pickup"],
            stores: ["target-1284"],
            zip: "98101",
            miles: 10,
          },
          email_on: true,
          push_on: true,
          paused: true,
        },
        local: ["Target Northgate"],
        email: "member@example.com",
        publicKey: "",
      }),
    );
    expect(html).toContain("Target Northgate · 10 mi around 98101");
    expect(html).toContain('placeholder="ZIP code"');
    expect(html).toContain("Switch to Standard");
    expect(html).toMatch(/data-tone="warn">Paused</);
    expect(html).toContain("2 consoles × 6 retailers");
  });

  it("PS5: the states that replace the dashboard are as they were", () => {
    const base = { local: [], email: "m@example.com", publicKey: "", settings: undefined };
    const ended = renderToStaticMarkup(
      h(Ps5Dashboard, {
        ...base,
        paid: false,
        plan: { ...active, usd: 5, next: null, active: false, status: "canceled" },
      }),
    );
    expect(ended).toContain("Your plan ended");
    expect(ended).toContain("Past invoices");
    expect(rendered(ended)).toEqual([]);
    const syncing = renderToStaticMarkup(h(Ps5Dashboard, { ...base, paid: true, plan: undefined }));
    expect(syncing).toContain("Confirming your plan…");
    const fresh = renderToStaticMarkup(h(Ps5Dashboard, { ...base, paid: false, plan: undefined }));
    expect(fresh).toContain("Choose your PS5");
  });

  it("graphics cards: six folded rows, no stores row and no plan change", () => {
    const html = renderToStaticMarkup(
      h(GpuDashboard, {
        paid: false,
        plan: { ...active, usd: 5 },
        settings: { rules: gpuDefaults(["5090", "5080"]), email_on: true, push_on: false, paused: false },
        email: "member@example.com",
        publicKey: "",
      }),
    );
    expect(rendered(html)).toEqual(
      ["notifications", "cards", "price", "retailers", "types", "plan"].map((id) => [id, false]),
    );
    expect(html).toContain("2 cards × 6 retailers");
    expect(html).not.toMatch(/Upgrade|Plus\b|ZIP|Nearby/);
    expect(html).not.toContain("dash-save");
    expect(html).not.toMatch(saveButton);
    expect(html).toMatch(/data-tone="ok">Saved</);
  });

  it("graphics cards: one card picked, and every retailer and every alert type is still there", () => {
    const html = renderToStaticMarkup(
      h(GpuDashboard, {
        paid: false,
        plan: { ...active, usd: 5 },
        settings: { rules: gpuDefaults(["5070"]), email_on: true, push_on: false, paused: false },
        email: "member@example.com",
        publicKey: "",
      }),
    );
    const shops = html.slice(html.indexOf('<section id="retailers"'), html.indexOf('<section id="types"'));
    const types = html.slice(html.indexOf('<section id="types"'), html.indexOf('<section id="plan"'));
    expect(gpuSellers).toHaveLength(6);
    for (const s of gpuSellers) expect(shops, s).toContain("<span>" + gpuShopNames[s] + "</span>");
    expect(shops.match(/aria-pressed=/g)).toHaveLength(6);
    for (const label of ["Shipping", "Online queue"]) expect(types, label).toContain("<span>" + label + "</span>");
    expect(types.match(/aria-pressed=/g)).toHaveLength(2);
    expect(shops + types).not.toMatch(/disabled=""|aria-disabled/);
    expect(html).not.toMatch(saveButton);
  });

  const pokemon = (extra: Record<string, unknown> = {}) => {
    const ids = products.slice(0, 2).map((p) => p.id);
    return renderToStaticMarkup(
      h(PokemonEditor, {
        current: { usd: 10, next: null, canceling: false, date: "Jan 28, 2027", until: Date.UTC(2027, 0, 28) },
        saved: ids,
        savedCaps: {},
        savedExcluded: [],
        requestedCaps: {},
        requestedIds: [],
        limit: 10,
        plan: 0,
        pending: false,
        choices: editorChoices(undefined, ids),
        plans,
        ...extra,
      } as Parameters<typeof PokemonEditor>[0]),
    );
  };

  it("Pokémon: the rows folded, the notifications row first, one price control per product in the price row", () => {
    const html = pokemon({ rows: true, lead: h("section", { id: "lead", "data-open": "false" }, "Notifications") });
    expect(rendered(html).map(([id]) => id)).toEqual([
      "lead",
      "products",
      "price",
      "retailers",
      "pokemon-preferences",
      "stores",
      "plan",
    ]);
    expect(rendered(html).every(([, open]) => !open)).toBe(true);
    // Four retailers are on, the fourth being Costco, which neither product is sold at: the count is what is saved.
    expect(html).toContain("2 / 10 products × 4 retailers");
    expect(html).toMatch(/data-tone="ok">Saved</);
    expect(html.match(/Maximum price in USD for/g)).toHaveLength(2);
    expect(html).not.toContain("dash-save");
    expect(html).not.toMatch(saveButton);
    // The old card's own heading, fold and jump anchor are gone from the dashboard.
    expect(html).not.toMatch(/Your products|Pokémon plan and billing|Bulk price limits/);
    // One aspect per row: each heading of the old card is now a row title, once.
    expect(html.match(/Select all alert types|Select all retailers/g) ?? []).toHaveLength(0);
    expect(html).toContain("In-store stock");
  });

  it("Pokémon: one product picked, and every retailer and every alert type is still there", () => {
    const id = products[0].id;
    const html = pokemon({ rows: true, saved: [id], choices: editorChoices(undefined, [id]) });
    const shops = html.slice(
      html.indexOf('<section id="retailers"'),
      html.indexOf('<section id="pokemon-preferences"'),
    );
    const types = html.slice(html.indexOf('<section id="pokemon-preferences"'), html.indexOf('<section id="stores"'));
    expect(monitoredShops).toEqual(["target", "walmart", "amazon", "costco"]);
    for (const s of monitoredShops) expect(shops, s).toContain('data-name="' + s + '"');
    expect(shops.match(/data-name="/g)).toHaveLength(4);
    expect(shops.match(/checked=""/g)).toHaveLength(4);
    expect(alertRoutes).toHaveLength(5);
    for (const k of alertRoutes) expect(types, k).toContain('data-name="' + k + '"');
    expect(types.match(/data-name="/g)).toHaveLength(5);
    expect(types.match(/checked=""/g)).toHaveLength(5);
    expect(shops + types).not.toMatch(/disabled=""|aria-disabled/);
    expect(html).toContain("1 / 10 products × 4 retailers");
    // The in-store row is there although the product has no store reports.
    expect(rendered(html).map(([row]) => row)).toContain("stores");
    expect(html).toContain("In-store stock near me");
    expect(html).not.toMatch(saveButton);
  });

  it("Pokémon: picks that come with a link wait for one tap, and nothing is saved before it", () => {
    const ids = products.slice(0, 2).map((p) => p.id);
    const extra = products[12].id;
    const html = pokemon({ rows: true, requestedIds: [extra], choices: editorChoices(undefined, [...ids, extra]) });
    expect(html).toContain("Add to my alerts");
    expect(html.match(/name="products"[^>]*checked=""|checked=""[^>]*name="products"/g)).toHaveLength(2);
    expect(html).toMatch(/data-tone="ok">Saved</);
    expect(html).not.toMatch(saveButton);
  });

  it("Pokémon: a link that asks for a plan opens the plan row", () => {
    const html = pokemon({ rows: true, plan: 20 });
    expect(rendered(html).find(([id]) => id === "plan")).toEqual(["plan", true]);
    expect(rendered(html).filter(([, open]) => open)).toHaveLength(1);
  });

  it("Pokémon: a scheduled plan keeps the row folded and says so on the row", () => {
    const html = pokemon({
      rows: true,
      current: { usd: 10, next: 5, canceling: false, date: "Jan 28, 2027", until: Date.UTC(2027, 0, 28) },
    });
    expect(rendered(html).find(([id]) => id === "plan")).toEqual(["plan", false]);
    expect(html).toContain("$10/month · $5/month from Jan 28, 2027");
    // What the row holds is what the old fold held.
    expect(html).toContain("From Jan 28, 2027, $5/month covers your first 5 saved products.");
  });

  it("Pokémon: without `rows` the editor is the one card the lightbox shows, unchanged", () => {
    const html = pokemon({ current: null, onSaved() {} });
    expect(rendered(html)).toEqual([]);
    expect(html).toContain("Your products");
    expect(html).toContain("Products saved");
    expect(html).toContain('id="pokemon-preferences"');
    expect(html).toContain(">Alert types<");
    expect(html).toContain(">Retailers<");
    expect(html.match(/Maximum price in USD for/g)).toHaveLength(2);
    expect(html).not.toMatch(/dash-sum|dash-save/);
  });
});

describe("the set-alert flows are not part of this", () => {
  it("no setup file draws a dashboard row, a sum line or the save bar", () => {
    for (const f of [
      "src/components/ps5/Setup.tsx",
      "src/components/gpu/Setup.tsx",
      "src/components/pokemon/PokemonSetup.tsx",
      "src/components/pokemon/SetupPanel.tsx",
    ]) {
      expect(read(f), f).not.toMatch(/DashKit|alerts\/Section|<Section\b|SaveBar|SumBanner/);
    }
    // The setup asks for the Pokémon preferences together, never one part.
    expect(read("src/components/pokemon/PokemonSetup.tsx")).not.toMatch(/\bpart=/);
    expect(read("src/components/pokemon/SetupPanel.tsx")).not.toMatch(/\brows\b/);
  });
});

describe("the pieces the rows are made of", () => {
  it("PS5: one alert type or one retailer at a time, with what goes with it", () => {
    const r = ps5Defaults(["disc"]);
    // Asking for in-store alerts brings Costco in; dropping Costco takes in-store alerts with it.
    const local = withRoute(r, "in-store");
    expect(local.routes).toContain("in-store");
    expect(local.shops).toContain("costco");
    expect(withRetailer(local, "costco").routes).not.toContain("in-store");
    // A store of a retailer goes when the retailer goes.
    expect(withRetailer({ ...local, stores: ["costco-1"] }, "costco").stores).toEqual([]);
    const types = renderToStaticMarkup(h(Ps5Types, { r, set() {}, standard: true, heading: false }));
    expect(types).not.toMatch(/<h3|Store pickup|In-store/);
    const shops = renderToStaticMarkup(h(Ps5Retailers, { r, set() {}, heading: false }));
    expect(shops).not.toContain("<h3");
    expect(shops).toContain("Select all");
    expect(shops).not.toContain("Costco");
    // The dashboard lists everything. What needs Plus is tagged for a Standard member and never pressed.
    const everyType = renderToStaticMarkup(h(Ps5Types, { r, set() {}, standard: true, heading: false, plus() {} }));
    for (const label of ["Shipping", "Online queue", "Store pickup", "In-store"]) expect(everyType).toContain(label);
    expect(everyType.match(/class="ps-plus"/g)).toHaveLength(2);
    expect(everyType.match(/aria-pressed="true"/g)).toHaveLength(2);
    const everyShop = renderToStaticMarkup(h(Ps5Retailers, { r, set() {}, heading: false, all: true, plus() {} }));
    for (const s of ps5Sellers) expect(everyShop).toContain(ps5ShopNames[s]);
    expect(everyShop.match(/class="ps-plus"/g)).toHaveLength(1);
    // A Plus member sees Costco off until in-store alerts are on; ticking it brings them along.
    const open = renderToStaticMarkup(h(Ps5Retailers, { r, set() {}, heading: false, all: true }));
    expect(open).toContain("Costco");
    expect(open).not.toContain("ps-plus");
    expect(open.match(/aria-pressed="false"/g)).toHaveLength(1);
    expect(withCostco(r).shops).toContain("costco");
    expect(withCostco(r).routes).toContain("in-store");
    expect(withCostco(withCostco(r))).toEqual(withCostco(r));
  });

  it("graphics cards: the queue keeps Best Buy", () => {
    const r = { ...gpuDefaults(["5090"]), shops: ["newegg" as const], routes: ["shipping" as const] };
    expect(gpuWithRoute(r, "queue").shops).toContain("best-buy");
    expect(gpuWithRetailer(gpuWithRoute(r, "queue"), "best-buy").routes).not.toContain("queue");
  });

  it("the sum line says how the last pick was saved, and never says saved when it was not", () => {
    const line = (saving: Saving) =>
      renderToStaticMarkup(
        h(SumBanner, {
          figures: "2 consoles × 6 retailers",
          note: "Shipping",
          state: h(SavePill, saving),
          alert: h(SaveAlert, saving),
        }),
      );
    const saved = line({ status: "saved" });
    expect(saved).toContain("2 consoles × 6 retailers");
    expect(saved).toMatch(/data-tone="ok">Saved</);
    expect(saved).not.toContain('role="alert"');
    expect(line({ status: "saving" })).toMatch(/>Saving…</);
    // Picks waiting for the short pause before they go out already read as saving.
    expect(line({ status: "saved", unsaved: true })).toMatch(/>Saving…</);
    const failed = line({ status: "failed", error: "Please wait a minute.", unsaved: true });
    expect(failed).toMatch(/data-tone="warn">Not saved</);
    expect(failed).toMatch(/role="alert">Please wait a minute\. <button[^>]*>Retry</);
    // Picks that cannot be saved yet say what is needed, and the words open the row.
    const stuck = line({ status: "saved", unsaved: true, problem: "Pick a store.", onShow() {} });
    expect(stuck).toMatch(/data-tone="warn">Not saved</);
    expect(stuck).toMatch(/role="alert"><button[^>]*>Pick a store\.</);
    expect(stuck).not.toContain("Retry");
    // The same words with nothing changed on the page are not an alarm.
    expect(line({ status: "saved", problem: "Pick a store." })).toMatch(/data-tone="ok">Saved</);
    for (const html of [saved, failed, stuck]) expect(html).not.toMatch(/dash-save|Discard|Undo/);
  });
});

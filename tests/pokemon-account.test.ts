import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi } from "vitest";
import { products, plans, type Retailer } from "@/lib/pokemon/catalog";
import { priceGuide } from "@/lib/pokemon/prices";
import type { Membership } from "@/lib/pokemon/store";

const user = { id: "a", email: "member@example.com" };
const ensureUser = vi.fn(async (): Promise<typeof user | null> => user);
const membership = vi.fn(
  async (): Promise<{
    sub?: Membership; ids: string[]; limit: number; caps?: Record<string, number>;
    emailEnabled?: boolean; eventsEnabled?: boolean; excludedRetailers?: Retailer[]; excludedRoutes?: string[];
  }> => ({
    ids: [],
    limit: 0,
  }),
);
const readPokemonDraft = vi.hoisted(() => vi.fn());
vi.mock("@/lib/pokemon/draftStore", () => ({ readPokemonDraft }));
vi.mock("@/lib/auth", () => ({ ensureUser: () => ensureUser() }));
vi.mock("@/lib/devices", () => ({ pushInstallations: async () => ({ devices: { active: 0, label: null }, installations: [] }) }));
vi.mock("@/lib/pokemon/store", () => ({ membership: () => membership() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  redirect: (url: string) => {
    throw new Error(url);
  },
}));
vi.mock("@/components/ui/PendingLink", () => ({ PendingLink: (props: Record<string, unknown>) => createElement("a", props) }));
vi.mock("@/components/account/SignOutButton", () => ({ SignOutButton: () => createElement("button", null, "Sign out") }));
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), hasDatabase: () => false }));
vi.mock("@/app/account/pokemon/PokemonChannels", () => ({ PokemonChannels: () => createElement("div", null, "Push setup") }));
const { default: Page } = await import("@/app/account/pokemon/page");
const render = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(await Page({ searchParams: Promise.resolve(query) }));
const selectedProducts = (page: string) => page.match(/<input[^>]*name="products"[^>]*checked=""/g) ?? [];
/** The dashboard saves each pick at once (owner, 2027-01-01): no button keeps or drops picks. */
const saveButton = /<button[^>]*>(?:Save\b[^<]*|Discard|Undo)</;
const add = products[0].id;
const sub: Membership = {
  id: "p",
  customer: "cus",
  usd: 5,
  status: "active",
  until_at: new Date(Date.now() + 86400000),
  canceling: false,
  next_usd: null,
};
describe("Pokémon account page", () => {
  it("returns to the intended product and plan after authentication", async () => {
    ensureUser.mockResolvedValueOnce(null);
    await expect(render({ add, plan: "10", redirect: "https://other.example.com" })).rejects.toThrow(
      "/?signin=1&next=" + encodeURIComponent("/account/pokemon?add=" + add + "&plan=10"),
    );
  });
  it("keeps selected retailer exclusions through sign-in", async () => {
    ensureUser.mockResolvedValueOnce(null);
    await expect(render({ step: "2", picks: add, exclude: "amazon,target", skip: "queue,preorder" })).rejects.toThrow(
      "/?signin=1&next=" + encodeURIComponent("/account/pokemon?step=2&picks=" + add + "&caps=7499&limits=50.0&exclude=target%2Camazon&skip=preorder%2Cqueue"),
    );
  });
  it("preserves the price-guide shortcut through sign-in and displays saved release preferences", async () => {
    ensureUser.mockResolvedValueOnce(null);
    await expect(render({ add, msrp: "1", redirect: "https://other.example.com" })).rejects.toThrow(
      "/?signin=1&next=" + encodeURIComponent("/account/pokemon?add=" + add + "&msrp=1"),
    );
    membership.mockResolvedValueOnce({ sub, ids: [add], limit: 5, eventsEnabled: true, excludedRoutes: ["queue"] });
    const page = await render();
    expect(page).toContain("Push setup");
    expect(page).toMatch(/aria-label="Drawings"[^>]*checked/);
    expect(page).not.toMatch(/aria-label="Queues"[^>]*checked/);
    expect(page).toContain("Select all alert types");
  });
  it("hides duplicate checkout while a payment is being verified and never grants access by URL", async () => {
    const page = await render({ paid: "1", add });
    expect(page).toContain("Confirming your payment");
    expect(page).not.toContain("Checkout →");
    expect(page).not.toContain("Push setup");
    expect(page).not.toContain('type="checkbox"');
  });
  it("starts with individual products for new members, even from a pricing link", async () => {
    const page = await render({ plan: "20" });
    expect(page).toContain("Choose your products");
    expect(page.match(/type="checkbox"/g)).toHaveLength(products.length);
    expect(page).not.toContain("iPhone pickup");
    expect(page).toContain("My Pokémon alerts");
    expect(page).not.toContain('href="/account"');
    expect(page).toContain("Sign out");
    expect(page).not.toContain('type="radio"');
    expect(page).not.toContain("Push setup");
  });
  it("opens a product link on product review, then the plans without waiting for a stock check", async () => {
    const page = await render({ add, plan: "10" });
    expect(page).toContain("Choose your products");
    expect(page).toContain(products[0].title);
    expect(page.match(/checked=""/g)).toHaveLength(1);
    expect(page).not.toContain("Choose a monthly plan");
    // No stock reading exists in this render. The plans open all the same.
    const review = await render({ picks: add, step: "3" });
    expect(review).not.toMatch(/Waiting for a recent check|Check again/);
    expect(review).toContain("Checkout · $5/mo");
    expect(review).not.toContain("Sign in to continue");
  });
  it("resumes the unpaid account’s saved list without enabling notifications or requesting payment", async () => {
    const { setupState } = await import("@/lib/pokemon/setup");
    const saved = setupState({ picks: add, step: "3", caps: "3456" });
    readPokemonDraft.mockResolvedValueOnce(saved);
    const page = await render();
    expect(page).toContain("Choose a monthly plan");
    expect(page).toContain(products[0].title);
    expect(page).toContain("Checkout · $5/mo");
    expect(page).not.toContain("$34.56");
    expect(saved.caps[add]).toBe(3456);
    expect(page).not.toContain("Push setup");
    expect(readPokemonDraft).toHaveBeenCalledWith("a");
    readPokemonDraft.mockResolvedValueOnce(saved);
    const referral = await render({ add: products[1].id });
    expect(referral).toContain("Step 1 of 3");
    expect(referral).not.toContain("Up to $34.56");
  });
  it("retains a cancelled checkout and shows the three paid tiers at step three even when sold out", async () => {
    const page = await render({ cancelled: "1", picks: add, plan: "10" });
    expect(page).toContain("Checkout was closed");
    expect(page).toContain(products[0].title);
    expect(page.match(/aria-label="Checkout ·/g)).toHaveLength(plans.length);
    expect(page).toContain("Checkout · $10/mo");
    expect(page).not.toContain("Push setup");
  });
  it("puts no stock-state label on a Costco product and no incident banner on the dashboard", async () => {
    const id = products.find((p) => p.stores.includes("costco"))!.id;
    for (const ids of [[id], []]) {
      membership.mockResolvedValueOnce({ sub, ids, limit: 5 });
      const page = await render(ids.length ? {} : { add: id });
      expect(page).not.toMatch(/Online alerts unavailable|Awaiting stock confirmation/);
      expect(page).not.toContain("Costco alerts are temporarily unavailable for selected bundles");
      expect(page).not.toContain("products recently checked");
      // A saved product is ticked. One a link asks for waits for a tap: a link alone changes no alerts.
      expect(selectedProducts(page)).toHaveLength(ids.length);
      if (!ids.length) expect(page).toContain("Add to my alerts");
    }
  });
  it("opens Costco checkout with no stock reading at all", async () => {
    const id = products.find((p) => p.stores.includes("costco"))!.id;
    const page = await render({ picks: id, step: "3" });
    expect(page).not.toMatch(/unavailable for this selection|Waiting for a recent check/);
    expect(page).not.toMatch(/<button[^>]*aria-label="Checkout ·[^>]*disabled=""/);
    expect(page).toContain("Checkout · $5/mo");
  });
  it("merges a signed-in draft without replacing saved products or starting a second checkout", async () => {
    membership.mockResolvedValueOnce({ sub, ids: [add], limit: 5 });
    const page = await render({
      step: "3",
      picks: products
        .slice(1, 6)
        .map((p) => p.id)
        .join(","),
    });
    expect(page).toContain("Your saved list is unchanged");
    // The plan is a row of the dashboard's accordion, folded like the others: no link asked for a plan here.
    expect(page).toMatch(/<section id="plan" data-open="false"/);
    expect(page).toContain("Billing and invoices");
    expect(page).toContain("Checks as fast as 5s");
    expect(page).not.toContain("Stock checks · Target 5s · Walmart &amp; Costco 15s · Amazon · Featured offer 60s · Other sellers 120s");
    expect(page).not.toContain("GameStop");
    expect(page).toContain("All retailers included");
    expect(page).not.toContain("Every supported store for each pick, at no extra cost.");
    expect(selectedProducts(page)).toHaveLength(1);
    expect(page).not.toContain("Checkout ·");
    membership.mockResolvedValueOnce({ sub, ids: [add], limit: 5 });
    const normal = await render({ step: "3", picks: products[1].id });
    // One more pick from a link: offered, not ticked. The dashboard has no save button.
    expect(normal).toContain("Add to my alerts");
    expect(selectedProducts(normal)).toHaveLength(1);
    expect(normal).not.toMatch(saveButton);
  });
  it("starts with all available retailers and displays saved filters without applying a shared link", async () => {
    membership.mockResolvedValueOnce({ sub, ids: [add], limit: 5 });
    expect(await render()).toContain("All selected");
    membership.mockResolvedValueOnce({ sub, ids: [add], limit: 5, excludedRetailers: ["target"] });
    const page = await render({ step: "3", picks: add, exclude: "amazon" });
    expect(page).toContain("Select all retailers");
    expect(page).toContain("Walmart · Amazon");
    expect(page).not.toMatch(/aria-label="Target"[^>]*checked/);
    expect(page).toMatch(/aria-label="Amazon"[^>]*checked/);
    expect(page).toContain("Setup excludes Amazon.");
    expect(page).toContain("Use setup filter");
    expect(page).toMatch(/data-tone="ok">Saved</);
    expect(page).not.toContain("Save retailers");
  });
  it("does not tick a linked product whose only retailer is off, and saves nothing by itself", async () => {
    const exclusive = products.find((p) => p.stores.length === 1 && p.stores[0] === "costco")!;
    membership.mockResolvedValueOnce({ sub, ids: [add], limit: 5, excludedRetailers: ["costco"] });
    const page = await render({ add: exclusive.id });
    // The product is one tap away. Ticked with its retailer off it is not sent (lib/autosave: held picks).
    expect(page).toContain("Add to my alerts");
    expect(selectedProducts(page)).toHaveLength(1);
    expect(page).not.toContain("No retailer for " + exclusive.title);
    expect(page).toMatch(/data-tone="ok">Saved</);
    expect(page).not.toMatch(saveButton);
    // Costco is listed although it is off and the saved product is not sold there.
    expect(page).toMatch(/data-name="costco"/);
  });
  it("lists the enabled stores of a saved product without a stock label", async () => {
    membership.mockResolvedValueOnce({ sub, ids: [add], limit: 5, excludedRetailers: ["target"] });
    const page = await render();
    expect(page).toContain("Walmart · Amazon</span>");
    expect(page).not.toContain("Awaiting stock confirmation");
    expect(page).not.toContain("Review retailer selection");
  });
  it("opens the signed-in checkout whichever retailers stay enabled", async () => {
    for (const exclude of ["target", "walmart,amazon,gamestop,costco"]) {
      const page = await render({ step: "3", picks: add, exclude });
      expect(page).not.toContain("Waiting for a recent check");
      expect(page).toContain("Checkout · $5/mo");
    }
  });
  it("displays saved limits and keeps a link's proposed limits for its additions", async () => {
    membership.mockResolvedValueOnce({ sub, ids: [add], limit: 5, caps: { [add]: 4599 }, emailEnabled: true });
    const page = await render({ picks: [add, products[1].id].join(","), caps: "1.10999" });
    expect(page).toContain('value="45.99"');
    // The addition is offered, not ticked: its limit comes along with the tap.
    expect(page).toContain("Picks from your link.");
    expect(page).toContain("Add to my alerts");
    expect(page).not.toContain('value="109.99"');
    expect(page).not.toContain('value="0.01"');
    expect(page.match(/Maximum price in USD for/g)).toHaveLength(1);
    expect(page).not.toMatch(saveButton);
  });
  it("offers the catalog price for an existing product as one tap, and keeps the saved limit until then", async () => {
    const cents = priceGuide(add).cents;
    const links: Record<string, string>[] = [{ add, msrp: "1" }, { picks: add, caps: String(cents) }];
    for (const query of links) {
      membership.mockResolvedValueOnce({ sub, ids: [add], limit: 5, caps: { [add]: 1 } });
      const page = await render(query);
      expect(page).toContain("Limit from your link · $" + (cents / 100).toFixed(2));
      expect(page).toContain("Use this limit");
      expect(page).toContain('value="0.01"');
      expect(page).not.toContain('value="' + (cents / 100).toFixed(2) + '"');
      expect(page).not.toMatch(saveButton);
    }
  });
  it("shows the automatically saved list after payment", async () => {
    membership.mockResolvedValueOnce({ sub, ids: [add], limit: 5 });
    const page = await render({ paid: "1" });
    expect(page).toContain("Your product list is saved");
    expect(page.indexOf("Plan active.")).toBeLessThan(page.indexOf('id="pokemon-notifications"'));
    expect(page).toMatch(/data-tone="ok">Saved</);
    expect(page).not.toContain("/account#notifications");
    expect(page).not.toContain("iPhone pickup");
    expect(page).toContain("Push setup");
    expect(page).not.toContain("Checkout ·");
  });
  it("offers the requested product after payment as one tap", async () => {
    membership.mockResolvedValueOnce({ sub, ids: [], limit: 5 });
    const page = await render({ paid: "1", add });
    expect(page).toContain("Push setup");
    expect(page).toContain("Add to my alerts");
    expect(page).toMatch(/>Choose a product</);
    expect(selectedProducts(page)).toHaveLength(0);
    expect(page).not.toMatch(saveButton);
    expect(page).toContain("/pokemon/help/manage-membership");
    expect(page).toContain("/pokemon/help/notifications");
  });
  it("does not displace paid selections at the limit, and leaves payment controls available through cancellation", async () => {
    membership.mockResolvedValueOnce({ sub: { ...sub, canceling: true }, ids: products.slice(1, 6).map((p) => p.id), limit: 5 });
    const page = await render({ add });
    expect(selectedProducts(page)).toHaveLength(5);
    expect(page).toContain("All slots are in use");
    expect(page).toContain("Resume renewal");
    expect(page).toContain("Billing and invoices");
    expect(page).not.toContain("Change plan");
  });
});

it("filters saved Pokémon choices by package without removing hidden saved items", async () => {
  membership.mockResolvedValueOnce({ sub, ids: [add], limit: 5 });
  const page = await render({ format: "tins" });
  expect(page).toContain("Filter by packaging");
  expect(page).toMatch(/aria-pressed="true"[^>]*>Tin<\/button>/);
  expect(page.match(/name="products"/g)).toHaveLength(4);
  expect(page).toContain("Mini Tin");
  expect(page).toMatch(/data-tone="ok">Saved</);
});

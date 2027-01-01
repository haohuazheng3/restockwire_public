import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/pokemon/setup/route";
import { PendingLink } from "@/components/ui/PendingLink";
import { SetupPanel } from "@/components/pokemon/SetupPanel";
import { listings, products } from "@/lib/pokemon/catalog";
import { setupState, type SetupAccess } from "@/lib/pokemon/setup";
import type { Stock } from "@/lib/pokemon/signals";

const session = vi.hoisted(() => ({ draft: vi.fn(), save: vi.fn(), user: vi.fn(), rate: vi.fn(), auth: vi.fn(), membership: vi.fn(), inventory: vi.fn() }));
vi.mock("@/lib/pokemon/draftStore", () => ({ readPokemonDraft: session.draft, savePokemonDraft: session.save }));
vi.mock("@/lib/auth", () => ({ ensureUser: session.user }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: session.rate }));
vi.mock("@clerk/nextjs/server", () => ({ auth: session.auth }));
vi.mock("@/lib/pokemon/store", () => ({ membership: session.membership, inventory: session.inventory }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/components/i18n/LangProvider", () => ({
  useLocale: () => ({ lang: "en" }), useAppLocale: () => null,
}));
vi.mock("@/components/pokemon/PokemonSignIn", () => ({ default: () => null }));

const product = products[0];
const second = products[1];
const guest = { account: null, verifiedListingKeys: [] };
const member = { ids: [second.id], limit: 5, caps: { [second.id]: 5375 }, excludedRetailers: [], subscribed: true };
const href = "/pokemon/setup?add=" + product.id + "&msrp=1";

function panel(access: SetupAccess, previous?: ReturnType<typeof setupState>) {
  return renderToStaticMarkup(createElement(SetupPanel, {
    access, href, previous,
    onChange: vi.fn(), reload: vi.fn(), close: vi.fn(),
  }));
}

describe("Pokémon alert lightbox", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    session.auth.mockResolvedValue({ userId: null });
    const stock = new Map<string, Stock>();
    for (const listing of listings) stock.set(listing.key, {
      listing: listing.key, state: "unavailable", candidate: "unavailable", price: null,
      checked_at: new Date(), streak: 2, last_restock: null,
    });
    session.inventory.mockResolvedValue(stock);
  });

  it("keeps normal setup URLs for sharing and identifies the dialog to assistive technology", () => {
    const markup = renderToStaticMarkup(createElement(PendingLink, { href }, "Set up alerts"));
    expect(markup).toContain('aria-haspopup="dialog"');
    expect(markup).toContain('href="' + href.replace("&", "&amp;") + '"');
  });

  it("answers a guest without loading any membership or any stock reading", async () => {
    const response = await GET();
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Vary")).toContain("Cookie");
    // Every listing, whatever the poller last read: tabs opened before this rule still read the field.
    expect(await response.json()).toEqual({ account: null, verifiedListingKeys: listings.map((l) => l.key) });
    expect(session.membership).not.toHaveBeenCalled();
    expect(session.inventory).not.toHaveBeenCalled();
  });

  it("scopes membership to the session and excludes billing data, with no stock read", async () => {
    session.auth.mockResolvedValue({ userId: "member" });
    session.inventory.mockRejectedValue(new Error("inventory unavailable"));
    session.membership.mockResolvedValue({ ...member, sub: { id: "private", customer: "private" }, email: "test@example.invalid" });
    const response = await GET();
    expect(session.membership).toHaveBeenCalledWith("member");
    expect(await response.json()).toEqual({ account: member, verifiedListingKeys: listings.map((l) => l.key) });
    expect(session.inventory).not.toHaveBeenCalled();
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("returns a private unpaid draft only to its owner", async () => {
    session.auth.mockResolvedValue({ userId: "owner" });
    session.membership.mockResolvedValue({ ...member, sub: null, limit: 0, ids: [], caps: {} });
    const draft = setupState({ picks: product.id, step: "3", caps: "4200" });
    session.draft.mockResolvedValue(draft);
    const response = await GET();
    expect(session.draft).toHaveBeenCalledWith("owner");
    expect((await response.json()).account.draft).toEqual(draft);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("accepts an authenticated, same-origin selection only, never delivery choices or payments", async () => {
    const path = "/pokemon/setup?step=3&picks=" + product.id + "&caps=4200";
    const send = (selection: string, origin = "https://restockwire.com") => POST(new Request("https://restockwire.com/api/pokemon/setup", {
      method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ selection, userId: "not-owner" }),
    }));
    expect((await send(path, "https://foreign.example")).status).toBe(403);
    expect((await send(path + "&mail=1")).status).toBe(400);
    expect((await send(path + "&plan=5")).status).toBe(400);
    expect((await send(path)).status).toBe(401);
    session.user.mockResolvedValue({ id: "owner" });
    session.rate.mockResolvedValue(false);
    expect((await send(path)).status).toBe(429);
    expect(session.save).not.toHaveBeenCalled();
    session.rate.mockResolvedValue(true);
    session.save.mockResolvedValue(true);
    expect(await (await send(path)).json()).toEqual({ saved: true });
    expect(session.save).toHaveBeenCalledWith("owner", expect.objectContaining({ ids: [product.id], caps: { [product.id]: 4200 } }));
  });
  it("does not offer a new plan if an account lookup failed", async () => {
    session.auth.mockResolvedValue({ userId: "member" });
    session.membership.mockRejectedValue(new Error("private details"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private details");
  });

  it("warns about a scheduled downgrade without exposing billing details", async () => {
    session.auth.mockResolvedValue({ userId: "member" });
    session.membership.mockResolvedValue({
      ...member, limit: 10, ids: products.slice(1, 6).map((p) => p.id),
      sub: { next_usd: 5, customer: "private" },
    });
    const access = await (await GET()).json();
    expect(access.account.renewalLimit).toBe(5);
    expect(access.account.sub).toBeUndefined();
    expect(panel(access)).toContain("Only your first 5 products will stay active at renewal.");
  });

  it("opens at the requested product, resumes a guest draft and keeps sign-in in the dialog", () => {
    const one = panel(guest);
    expect(one).toContain("Step 1 of 3");
    expect(one).toContain('aria-label="' + product.title + '" checked=""');
    const state = setupState({ picks: product.id, caps: "4200", plan: "10", step: "3", mail: "1" });
    const three = panel(guest, state);
    expect(three).toContain("Step 3 of 3");
    // The card over the email field shows the pick and the plan the link named.
    expect(three).toContain(product.title);
    expect(three).not.toMatch(/Item limit|\$42\.00|Any price|Stock only/);
    expect(three).toContain("10 products · $10/mo");
    expect(three).not.toMatch(/No charge to verify|\/month for up to/);
    expect(three.match(/\$\d+(?:\.\d+)?/g)).toEqual(["$10"]);
    expect(three).toContain("Confirm your alerts");
    expect(three).not.toMatch(/Email alerts|Checkout ·|Choose ·|Change plan|Monthly Pokémon plans/);
    expect(three).not.toContain("?signin=1");
  });

  it.each([[5, 5], [6, 10], [10, 10], [11, 20], [20, 20]])(
    "shows a guest with %i picks the card with the $%i plan over the email form, and no plan to pick yet",
    (count, fee) => {
      const picks = products.slice(0, count).map(p => p.id).join(",");
      const verifiedListingKeys = listings.filter(l => l.store === "costco").map(l => l.key);
      const state = setupState({ picks, step: "3" });
      const html = panel({ account: null, verifiedListingKeys }, state);
      expect(html).toContain('data-setup-stage="email"');
      expect(html).toContain("Confirm your alerts");
      expect(html).toContain('aria-label="Edit products · ' + count + ' products"');
      expect(html).toContain(fee + " products · $" + fee + "/mo");
      expect(html.match(/\$\d+(?:\.\d+)?/g)).toEqual(["$" + fee]);
      // The card sits in the place the sign-in form follows (the form itself is mocked out in this file).
      expect(html.indexOf('aria-label="Your alerts"')).toBeGreaterThan(-1);
      expect(html.indexOf('aria-label="Your alerts"')).toBeLessThan(html.indexOf('class="pokemon-email"'));
      // Nothing picks a plan or opens checkout before the code.
      expect(html).not.toMatch(/Monthly Pokémon plans|Choose ·|Checkout ·|Change plan|View all |No charge to verify/);
      expect(html).toContain(">Back</button>");
    },
  );

  it("takes a guest with a Costco pick to the card and the email field when no stock reading exists", () => {
    const picks = listings.find(l => l.store === "costco")!.product.id;
    const html = panel(guest, setupState({ picks, step: "3" }));
    expect(html).not.toMatch(/Check again|unavailable for this selection|Online alerts unavailable/);
    expect(html).toContain('aria-label="Your alerts"');
    expect(html).toContain('class="pokemon-email"');
    expect(html).toContain(">Back</button>");
    expect(html.slice(html.indexOf("<ol"), html.indexOf("</ol>"))).not.toContain('disabled=""');
  });

  it("loads existing members' editor and preserves previously saved limits instead of offering checkout", () => {
    const html = panel({ account: member, verifiedListingKeys: listings.map((l) => l.key) });
    expect(html).toContain("Your products");
    expect(html).toContain("Up to $53.75");
    expect(html).toContain("Save 2 products");
    expect(html).not.toContain("Continue ·");
    const billing = panel({ ...guest, account: { ...member, limit: 0 } });
    expect(billing).toContain("Check your membership");
    expect(billing).not.toContain("Step 1 of 3");
  });
});

import { describe, expect, it, vi } from "vitest";
import { products } from "@/lib/pokemon/catalog";
import { setupState, setupUrl } from "@/lib/pokemon/setup";
import { pendingPokemonSetup, pokemonDestination } from "@/lib/pokemon/checkoutRequest";
import { parseSelection, selectionUrl, resumeSelection } from "@/lib/pokemon/draft";
import { pokemonReceipt } from "@/lib/pokemon/receipt";

const list = vi.hoisted(() => vi.fn());
vi.mock("@/lib/stripe", () => ({ stripe: () => ({ checkout: { sessions: { list } } }) }));

const state = setupState({ picks: products[0].id, step: "3", plan: "5", mail: "1", events: "1", caps: "5000" });
const target = setupUrl(state);

describe("checkout from a Pokémon email dialog", () => {
  it("restores a selection without a payment request, a plan or notification flags", () => {
    const selected = selectionUrl(state);
    expect(pendingPokemonSetup(selected)).toBe(selected);
    const draft = parseSelection(selected);
    expect(draft).toMatchObject({ ids: state.ids, caps: state.caps, step: 3, usd: 0, emailEnabled: false, eventsEnabled: false });
    expect(resumeSelection({}, draft)).toBe(draft);
    for (const query of [{ step: "1" }, { add: products[1].id }, { focus: "target" }, { plan: "10" }, { cancelled: "1" }]) {
      expect(resumeSelection(query, draft)).toBeUndefined();
    }
    for (const invalid of [target, selected + "&mail=1", selected + "&step=1", selected + "&action=checkout", selected + "&picks=unknown",
      "/pokemon/setup?step=3&picks=bogus", "/pokemon/setup?step=1", "x".repeat(5000), undefined, {}, null]) {
      expect(parseSelection(invalid)).toBeUndefined();
    }
    for (const invalid of ["/#notify", "/?signin=1", "/account/pokemon", "//example.org/pokemon/setup", "/pokemon/setup"]) {
      expect(pendingPokemonSetup(invalid)).toBeUndefined();
    }
  });
  it("keeps redirects local to the two Pokémon flows", () => {
    expect(pokemonDestination(target)).toBe(target);
    expect(pokemonDestination("/account/pokemon?add=abc")).toBe("/account/pokemon?add=abc");
    for (const url of ["/account", "/pokemon/setup/../", "//example.org", "/pokemon/setup#alert", "/pokemon/setup\\@example.com"]) {
      expect(pokemonDestination(url)).toBeUndefined();
    }
  });
});

describe("verified Pokémon purchase analytics", () => {
  const sub = { id: "sub_example", customer: "cus_example", usd: 10, until_at: new Date(Date.now() + 86400000), status: "active", canceling: false, next_usd: null };
  const session = {
    id: "cs_example", mode: "subscription", payment_status: "paid", status: "complete",
    metadata: { app: "restockwire-pokemon", userId: "abc" }, client_reference_id: "abc",
    subscription: sub.id, customer: sub.customer, currency: "usd", amount_total: 725, created: Math.floor(Date.now() / 1000),
  };
  it("reports the verified amount with a stable ID and no provider ID", async () => {
    list.mockResolvedValue({ data: [session] });
    const receipt = await pokemonReceipt("abc", sub);
    expect(receipt).toEqual({ amount: 7.25, currency: "usd", item: "restockwire-pokemon", id: expect.stringMatching(/^[a-f0-9]{24}$/) });
    expect(receipt).toEqual(await pokemonReceipt("abc", sub));
    expect(list).toHaveBeenCalledWith({ subscription: sub.id, limit: 1, status: "complete" }, expect.anything());
  });
  it("ignores mismatched, stale, unpaid or unverified purchases without breaking the account", async () => {
    for (const patch of [{ customer: "other" }, { status: "open" }, { payment_status: "unpaid" }, { client_reference_id: "other" },
      { subscription: "sub_other" }, { metadata: { app: "other", userId: "abc" } }, { amount_total: null },
      { amount_total: 0 }, { payment_status: "no_payment_required", amount_total: 0 }, { created: 100 }]) {
      list.mockResolvedValueOnce({ data: [{ ...session, ...patch }] });
      expect(await pokemonReceipt("abc", sub)).toBeUndefined();
    }
    list.mockRejectedValueOnce(new Error("offline"));
    expect(await pokemonReceipt("abc", sub)).toBeUndefined();
  });
});

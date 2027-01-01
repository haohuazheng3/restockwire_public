import { describe, expect, it } from "vitest";
import { deferredReason, readCheckout } from "@/lib/pokemon/planCheckout";

const answer = (status: number, body: unknown) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

describe("plan checkout answer", () => {
  it("opens payment only for a checkout address", async () => {
    const open = await readCheckout(answer(200, { url: "https://checkout.stripe.com/c/pay/cs_test_1" }));
    expect(open).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    expect(deferredReason(open)).toBeUndefined();
    for (const body of [{}, { url: "" }, { url: 5 }, null]) {
      expect(await readCheckout(answer(200, body))).toEqual({ error: "" });
    }
  });
  it("sends an existing member or an expired session to the account view", async () => {
    for (const status of [401, 409]) {
      const stale = await readCheckout(answer(status, { error: "You already have a Pokémon subscription" }));
      expect(stale).toEqual({ stale: true });
      expect(deferredReason(stale)).toBe("member");
    }
  });
  it("keeps the selection when a pick can’t be confirmed right now", async () => {
    const held = await readCheckout(answer(503, { error: "Waiting for a recent check." }));
    expect(held).toEqual({ error: "Waiting for a recent check." });
    expect(deferredReason(held)).toBe("unconfirmed");
    expect(await readCheckout(answer(400, { error: { nested: true } }))).toEqual({ error: "" });
  });
  it("lets a body that is not JSON surface as a failed request", async () => {
    await expect(readCheckout({ status: 500, ok: false, json: async () => { throw new SyntaxError("bad"); } })).rejects.toThrow();
  });
});

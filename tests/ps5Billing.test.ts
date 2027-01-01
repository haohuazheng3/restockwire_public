import type Stripe from "stripe";
import { describe, it, expect } from "vitest";
import { psSession, psApp, paidSession, subscriptionInfo, planUpdate } from "../src/lib/ps5/billing";
import { models, psBase, type Plan, item } from "../src/lib/ps5/catalog";
import {
  defaults,
  standardOnly,
  normalizeRules,
  matchesPlan,
  validRules,
  chosenMethods,
} from "../src/lib/ps5/rules";
import { selectionError, storeModels } from "../src/lib/ps5/selection";
import { GET as go } from "../src/app/api/ps5/go/route";
const person = { id: "test-ps", email: "test@example.com" };
const meta = { app: psApp, userId: person.id, watch: "ps-token" };
const rules = defaults([...models]);
rules.routes.push("in-store");
rules.stores.push("costco-1718");
rules.zip = "99352";
const standard = standardOnly(rules);
const stamp = 1800000000;
function sub(price: Plan = 5, patch: Record<string, unknown> = {}) {
  return {
    id: "sub_ps",
    status: "active",
    customer: "cus_ps",
    metadata: { ...meta },
    cancel_at_period_end: false,
    items: {
      data: [
        {
          id: "si_ps",
          quantity: 1,
          current_period_end: stamp,
          price: {
            id: "price_" + price,
            product: "prod_ps",
            unit_amount: price * 100,
            currency: "usd",
            recurring: { interval: "month", interval_count: 1 },
          },
        },
      ],
    },
    ...patch,
  } as unknown as Stripe.Subscription;
}
function session(patch: Record<string, unknown> = {}) {
  return {
    mode: "subscription",
    metadata: { ...meta },
    status: "complete",
    payment_status: "paid",
    customer: "cus_ps",
    amount_subtotal: 500,
    amount_total: 500,
    client_reference_id: person.id,
    subscription: sub(),
    currency: "usd",
    ...patch,
  } as unknown as Stripe.Checkout.Session;
}
describe("PS5 Stripe subscriptions", () => {
  for (const plan of [5, 8] as const)
    it("creates one transparent recurring US plan at $" + plan, () => {
      const p = psSession(person, plan, plan === 8 ? rules : standard, meta.watch, stamp);
      const product = p.line_items![0].price_data!;
      expect(p.mode).toBe("subscription");
      expect(p.metadata).toEqual(meta);
      expect(p.subscription_data!.metadata).toEqual(meta);
      expect(p.subscription_data).not.toHaveProperty("trial_period_days");
      expect(product.recurring).toEqual({ interval: "month" });
      expect(product.currency).toBe("usd");
      expect(product.unit_amount).toBe(plan * 100);
      expect(JSON.stringify(p.custom_text?.submit)).toContain("Renews automatically");
      expect(p.allow_promotion_codes).toBe(true);
      // The checkout page is headed with the site's name, not the name of the Stripe account.
      expect(p.branding_settings?.display_name).toBe("RestockWire");
      expect(p.success_url).toBe(psBase + "/account/ps5?paid=1");
      expect(p.cancel_url).toBe(psBase + "/ps5?setup=resume");
      expect(JSON.stringify(p)).not.toMatch(/pokemon|duo|zip|99352|1718/i);
    });
  it("prevents local stock on the $5 plan and Plus with no eligible store", () => {
    expect(() => psSession(person, 5, rules, meta.watch, stamp)).toThrow();
    expect(() => psSession(person, 8, standard, meta.watch, stamp)).toThrow();
    expect(standard.zip).toBe("");
    expect(standard.stores).toEqual([]);
    expect(standard.shops).not.toContain("costco");
    expect(normalizeRules({ ...rules, models: [...rules.models].reverse() })).toEqual(normalizeRules(rules));
    expect(validRules({ ...rules, miles: 50 })).toBe(false);
    expect(matchesPlan({ ...rules, stores: ["target-1"] }, 8)).toBe(false);
    expect(validRules({ ...rules, stores: ["costco-1", "costco-2", "costco-3", "costco-4"] })).toBe(false);
  });
  it("checks exact app, payer, monthly interval, amount, quantity and payment state", () => {
    const paid = (s: Stripe.Checkout.Session) => paidSession(s, person.id, meta.watch, 5);
    expect(paid(session())?.id).toBe("sub_ps");
    for (const p of [
      { client_reference_id: "other" },
      { amount_subtotal: 800 },
      { status: "expired" },
      { mode: "payment" },
      { currency: "eur" },
      { payment_status: "unpaid" },
      { customer: "other" },
      { metadata: { ...meta, app: "restockwire-pokemon" } },
      { subscription: sub(8) },
      { subscription: sub(5, { metadata: { ...meta, watch: "other" } }) },
      { subscription: sub(5, { status: "incomplete" }) },
      { subscription: sub(5, { metadata: { ...meta, app: "restockwire" } }) },
    ])
      expect(paid(session(p))).toBeNull();
    expect(
      paid(
        session({
          payment_status: "no_payment_required",
          allow_promotion_codes: true,
          amount_total: 0,
          total_details: { amount_discount: 500 },
        }),
      )?.id,
    ).toBe("sub_ps");
    expect(
      paid(
        session({
          payment_status: "no_payment_required",
          allow_promotion_codes: true,
          amount_total: 0,
          total_details: { amount_discount: 0 },
        }),
      ),
    ).toBeNull();
    const annual = sub();
    annual.items.data[0].price.recurring!.interval = "year";
    expect(subscriptionInfo(annual)).toBeNull();
    const multi = sub();
    multi.items.data[0].quantity = 2;
    expect(subscriptionInfo(multi)).toBeNull();
  });
  it("invoices upgrades immediately and never starts an unpaid Plus upgrade", () => {
    const up = planUpdate(sub(), "upgrade");
    expect(up.items?.[0].price_data?.unit_amount).toBe(800);
    expect(up.proration_behavior).toBe("always_invoice");
    expect(up.payment_behavior).toBe("error_if_incomplete");
    expect(() => planUpdate(sub(5, { status: "past_due" }), "upgrade")).toThrow();
    expect(() => planUpdate(sub(8), "upgrade")).toThrow();
    expect(() => planUpdate(sub(5, { cancel_at_period_end: true }), "upgrade")).toThrow();
  });
  it("keeps Plus through renewal, allows undo and creates no cancellation credits", () => {
    const down = planUpdate(sub(8), "downgrade");
    expect(down.proration_behavior).toBe("none");
    expect(down.items?.[0].price_data?.unit_amount).toBe(500);
    const later = sub(5, { metadata: { ...meta, ...(down.metadata as object) } });
    expect(subscriptionInfo(later)).toMatchObject({ usd: 8, next: 5 });
    expect(planUpdate(later, "cancel")).toEqual({ cancel_at_period_end: true, proration_behavior: "none" });
    expect(() => planUpdate(later, "downgrade")).toThrow();
    expect(planUpdate(later, "keep")).toMatchObject({
      proration_behavior: "none",
      items: [{ price_data: { unit_amount: 800 } }],
    });
    later.items.data[0].current_period_end += 3600 * 24 * 31;
    expect(subscriptionInfo(later)).toMatchObject({ usd: 5, next: null });
  });
  it("opens a plan on the selection alone, with no stock reading behind it", () => {
    // Nothing here passes a reading: a plan is bought whatever the poller last saw.
    expect(selectionError(standard, 5)).toBeNull();
    expect(selectionError(rules, 8)).toBeNull();
    expect(selectionError(rules, 5)).toBeTruthy();
    expect(selectionError(standard, 8)).toBeTruthy();
    expect(selectionError({ ...standard, routes: ["queue"], shops: ["best-buy"] }, 5)).toBeTruthy();
    expect(selectionError({ ...standard, shops: ["gamestop"] }, 5)).toBeNull();
    const allLocal = structuredClone(rules);
    allLocal.routes.push("pickup");
    expect(matchesPlan(allLocal, 8)).toBe(false);
    expect(chosenMethods(allLocal)).toEqual(rules);
    // A store is tickable by what it sells: a Target store needs order pickup, a warehouse carries every bundle.
    expect(storeModels({ shop: "costco", pickup: false })).toEqual([...models]);
    expect(storeModels({ shop: "target", pickup: true })).toEqual([...models]);
    expect(storeModels({ shop: "target", pickup: false })).toEqual([]);
  });
  it("only redirects an alert to its actual seller, with the correct warehouse", () => {
    const get = (q: string) => go(new Request(psBase + "/api/ps5/go?" + q));
    expect(get("offer=amazon:B0FTMY4YZ2").headers.get("location")).toBe(item("amazon", "pro").url);
    expect(get("offer=costco:1792105&store=1718").headers.get("location")).toContain("/richland-wa-1718.html");
    expect(get("offer=costco:1792105&store=000000").status).toBe(404);
    expect(get("offer=https://example.com").status).toBe(404);
  });
});

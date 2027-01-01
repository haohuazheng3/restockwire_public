import type Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { goldApp, goldSession, paidSession, planUpdate, subscriptionInfo } from "@/lib/gold/billing";
import { goldBase, groups } from "@/lib/gold/catalog";
import { listings } from "@/lib/gold/listings";
import { defaults } from "@/lib/gold/rules";
import { GET as go } from "../src/app/api/gold/go/route";

const person = { id: "test-gold", email: "test@example.com" };
const meta = { app: goldApp, userId: person.id, watch: "gold-token" };
const rules = defaults([...groups]);
const stamp = 1800000000;
function sub(cents = 1000, patch: Record<string, unknown> = {}) {
  return {
    id: "sub_gold",
    status: "active",
    customer: "cus_gold",
    metadata: { ...meta },
    cancel_at_period_end: false,
    items: {
      data: [
        {
          id: "si_gold",
          quantity: 1,
          current_period_end: stamp,
          price: {
            id: "price_gold",
            product: "prod_gold",
            unit_amount: cents,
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
    customer: "cus_gold",
    amount_subtotal: 1000,
    amount_total: 1000,
    client_reference_id: person.id,
    subscription: sub(),
    currency: "usd",
    ...patch,
  } as unknown as Stripe.Checkout.Session;
}

describe("gold Stripe subscriptions", () => {
  it("opens one $10 monthly plan under the site's own name, tagged for this board", () => {
    const s = goldSession(person, 10, rules, meta.watch, stamp);
    expect(s.mode).toBe("subscription");
    expect(s.metadata).toEqual(meta);
    expect(s.subscription_data?.metadata).toEqual(meta);
    const line = s.line_items![0];
    expect(line.quantity).toBe(1);
    expect(line.price_data).toMatchObject({ currency: "usd", unit_amount: 1000, recurring: { interval: "month" } });
    expect(line.price_data!.product_data!.name).toBe("RestockWire Costco gold alerts");
    expect(s.branding_settings?.display_name).toBe("RestockWire");
    expect(s.success_url).toBe(goldBase + "/account/gold?paid=1");
    expect(s.cancel_url).toBe(goldBase + "/gold?setup=resume");
    const note = JSON.stringify(s.custom_text);
    expect(note).toContain("1 oz bars, Small bars, Large bars, Gold coins");
    expect(note).toContain("$10 USD per month");
    expect(note).toContain("Gold is bought from Costco, not from RestockWire.");
    expect(() => goldSession(person, 10, { ...rules, groups: [] }, meta.watch, stamp)).toThrow();
    expect(() => goldSession(person, 5 as never, rules, meta.watch, stamp)).toThrow();
    expect(goldApp).toBe("restockwire-gold");
  });

  it("checks exact app, payer, monthly interval, amount, quantity and payment state", () => {
    const paid = (s: Stripe.Checkout.Session) => paidSession(s, person.id, meta.watch, 10);
    expect(paid(session())?.id).toBe("sub_gold");
    for (const p of [
      { client_reference_id: "other" },
      { amount_subtotal: 500 },
      { status: "expired" },
      { mode: "payment" },
      { currency: "eur" },
      { payment_status: "unpaid" },
      { customer: "other" },
      { metadata: { ...meta, app: "restockwire-gpu" } },
      { subscription: sub(500) },
      { subscription: sub(1000, { metadata: { ...meta, watch: "other" } }) },
      { subscription: sub(1000, { status: "incomplete" }) },
      { subscription: sub(1000, { metadata: { ...meta, app: "restockwire" } }) },
    ])
      expect(paid(session(p)), JSON.stringify(Object.keys(p))).toBeNull();
    const annual = sub();
    annual.items.data[0].price.recurring!.interval = "year";
    expect(subscriptionInfo(annual)).toBeNull();
    const multi = sub();
    multi.items.data[0].quantity = 2;
    expect(subscriptionInfo(multi)).toBeNull();
    expect(subscriptionInfo(sub())).toMatchObject({
      uid: person.id,
      usd: 10,
      next: null,
      customer: "cus_gold",
      canceling: false,
    });
  });

  it("only ends or resumes renewal: there is no other plan to move to", () => {
    expect(planUpdate(sub(), "cancel")).toEqual({ cancel_at_period_end: true, proration_behavior: "none" });
    expect(planUpdate(sub(1000, { cancel_at_period_end: true }), "resume")).toEqual({
      cancel_at_period_end: false,
      proration_behavior: "none",
    });
    expect(() => planUpdate(sub(), "resume")).toThrow("Plan changed");
    expect(() => planUpdate(sub(1000, { status: "canceled" }), "cancel")).toThrow("Invalid subscription");
  });

  it("only redirects an alert to the listing at Costco", async () => {
    const l = listings[0];
    const hit = go(new Request("https://restockwire.com/api/gold/go?offer=" + encodeURIComponent(l.key)));
    expect(hit.status).toBe(302);
    expect(hit.headers.get("location")).toBe(l.url);
    expect(hit.headers.get("x-robots-tag")).toContain("noindex");
    expect(go(new Request("https://restockwire.com/api/gold/go?offer=https://example.com")).status).toBe(404);
    expect(go(new Request("https://restockwire.com/api/gold/go?offer=costco:1234567")).status).toBe(404);
    expect(go(new Request("https://restockwire.com/api/gold/go")).status).toBe(404);
  });
});

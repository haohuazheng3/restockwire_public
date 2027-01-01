import type Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { gpuApp, gpuSession, paidSession, planUpdate, subscriptionInfo } from "@/lib/gpu/billing";
import { gpuBase, models } from "@/lib/gpu/catalog";
import { offers } from "@/lib/gpu/listings";
import { defaults } from "@/lib/gpu/rules";
import { GET as go } from "../src/app/api/gpu/go/route";

const person = { id: "test-gpu", email: "test@example.com" };
const meta = { app: gpuApp, userId: person.id, watch: "gpu-token" };
const rules = defaults([...models]);
const stamp = 1800000000;
function sub(cents = 500, patch: Record<string, unknown> = {}) {
  return {
    id: "sub_gpu",
    status: "active",
    customer: "cus_gpu",
    metadata: { ...meta },
    cancel_at_period_end: false,
    items: {
      data: [
        {
          id: "si_gpu",
          quantity: 1,
          current_period_end: stamp,
          price: {
            id: "price_gpu",
            product: "prod_gpu",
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
    customer: "cus_gpu",
    amount_subtotal: 500,
    amount_total: 500,
    client_reference_id: person.id,
    subscription: sub(),
    currency: "usd",
    ...patch,
  } as unknown as Stripe.Checkout.Session;
}

describe("graphics card Stripe subscriptions", () => {
  it("opens one $5 monthly plan under the site's own name, tagged for this board", () => {
    const s = gpuSession(person, 5, rules, meta.watch, stamp);
    expect(s.mode).toBe("subscription");
    expect(s.metadata).toEqual(meta);
    expect(s.subscription_data?.metadata).toEqual(meta);
    const line = s.line_items![0];
    expect(line.quantity).toBe(1);
    expect(line.price_data).toMatchObject({ currency: "usd", unit_amount: 500, recurring: { interval: "month" } });
    expect(line.price_data!.product_data!.name).toBe("RestockWire graphics card alerts");
    expect(s.branding_settings?.display_name).toBe("RestockWire");
    expect(s.success_url).toBe(gpuBase + "/account/gpu?paid=1");
    expect(s.cancel_url).toBe(gpuBase + "/gpu?setup=resume");
    const note = JSON.stringify(s.custom_text);
    expect(note).toContain("RTX 5090, RTX 5080, RTX 5070");
    expect(note).toContain("$5 USD per month");
    expect(() => gpuSession(person, 5, { ...rules, models: [] }, meta.watch, stamp)).toThrow();
    expect(gpuApp).toBe("restockwire-gpu");
  });

  it("checks exact app, payer, monthly interval, amount, quantity and payment state", () => {
    const paid = (s: Stripe.Checkout.Session) => paidSession(s, person.id, meta.watch, 5);
    expect(paid(session())?.id).toBe("sub_gpu");
    for (const p of [
      { client_reference_id: "other" },
      { amount_subtotal: 800 },
      { status: "expired" },
      { mode: "payment" },
      { currency: "eur" },
      { payment_status: "unpaid" },
      { customer: "other" },
      { metadata: { ...meta, app: "restockwire-ps5" } },
      { subscription: sub(800) },
      { subscription: sub(500, { metadata: { ...meta, watch: "other" } }) },
      { subscription: sub(500, { status: "incomplete" }) },
      { subscription: sub(500, { metadata: { ...meta, app: "restockwire" } }) },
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
      usd: 5,
      next: null,
      customer: "cus_gpu",
      canceling: false,
    });
  });

  it("only ends or resumes renewal: there is no other plan to move to", () => {
    expect(planUpdate(sub(), "cancel")).toEqual({ cancel_at_period_end: true, proration_behavior: "none" });
    expect(planUpdate(sub(500, { cancel_at_period_end: true }), "resume")).toEqual({
      cancel_at_period_end: false,
      proration_behavior: "none",
    });
    expect(() => planUpdate(sub(), "resume")).toThrow("Plan changed");
    expect(() => planUpdate(sub(500, { status: "canceled" }), "cancel")).toThrow("Invalid subscription");
  });

  it("only redirects an alert to the listing at its retailer", async () => {
    const o = offers[0];
    const hit = go(new Request("https://restockwire.com/api/gpu/go?offer=" + encodeURIComponent(o.key)));
    expect(hit.status).toBe(302);
    expect(hit.headers.get("location")).toBe(o.url);
    expect(hit.headers.get("x-robots-tag")).toContain("noindex");
    expect(go(new Request("https://restockwire.com/api/gpu/go?offer=https://example.com")).status).toBe(404);
    expect(go(new Request("https://restockwire.com/api/gpu/go")).status).toBe(404);
  });
});

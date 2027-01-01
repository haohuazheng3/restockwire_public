import { createHash } from "node:crypto";
import { stripe } from "../stripe";
import { pokemonApp } from "./billing";
import type { Membership } from "./store";

// A return URL is a hint, never proof of payment. Resolve the active subscription
// from our own database, keeping checkout identifiers out of browser URLs.
export async function pokemonReceipt(uid: string, sub: Membership) {
  if (!sub.id.startsWith("sub_") || sub.status !== "active" || sub.until_at.getTime() <= Date.now()) return;
  try {
    const { data: [session] } = await stripe().checkout.sessions.list(
      { subscription: sub.id, status: "complete", limit: 1 },
      { timeout: 1800, maxNetworkRetries: 0 },
    );
    if (!session || session.mode !== "subscription" || session.status !== "complete" ||
        session.payment_status !== "paid" || session.metadata?.app !== pokemonApp ||
        session.metadata.userId !== uid || session.client_reference_id !== uid ||
        session.subscription !== sub.id || session.customer !== sub.customer ||
        session.currency !== "usd" || !session.amount_total || !Number.isSafeInteger(session.amount_total) ||
        session.amount_total < 0 || Date.now() - session.created * 1000 > 48 * 3600_000) return;
    return {
      item: pokemonApp, currency: "usd", amount: session.amount_total / 100,
      id: createHash("sha256").update(session.id).digest("hex").slice(0, 24),
    };
  } catch {
    // Analytics failure must never block access or modify a membership.
    return;
  }
}

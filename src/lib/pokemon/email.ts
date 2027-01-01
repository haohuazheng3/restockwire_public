import { Resend } from "resend";
import { env } from "../env";
import { SUPPORT_REPLY_TO } from "../mail/resend";
import type { eventMessage } from "./events";
import { retailers, type Listing } from "./catalog";
import { listedPrice } from "./prices";

export const amazonSellerTip = "Look for “Sold by Amazon.com”. Check Other Sellers if needed.";

export class PokemonMailError extends Error {
  constructor(readonly retryAfterSec = 0) {
    super("Could not send Pokémon email");
  }
}

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

type Notice = ReturnType<typeof eventMessage>;
async function send(to: string, key: string, alert?: { listing: Listing; price: number | null }, event?: Notice): Promise<string> {
  const apiKey = env.resendKey();
  if (!apiKey || !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(to)) throw new PokemonMailError();
  const settings = new URL("/account/pokemon#pokemon-notifications", env.siteUrl()).href;
  const item = alert?.listing;
  const shop = item && retailers[item.store];
  const price = alert?.price == null ? null : "$" + (alert.price / 100).toFixed(2);
  // Costco reports stock without a price. Name the dated listing price as such.
  const listed = item?.store === "costco" && !price ? listedPrice(item.product.id) : undefined;
  const title = event ? event.title : item ? item.product.title + (item.variant ? " · " + item.variant : "") : "Pokémon alert test";
  const subject = event ? event.title + " · " + event.body.split(" · ")[0] : alert
    ? `${title} available at ${shop}${price ? " · " + price : listed ? " · last listed at " + listed : ""}`
    : "RestockWire · Pokémon alert test";
  const message = event ? event.body + ". " + event.note : alert
    ? `Available online at ${shop}${price ? " for " + price : ""}. ` + (listed ? `Last listed at ${listed}. ` : "") +
      (item?.store === "amazon" ? amazonSellerTip + " " : "") + "Check the price and availability at checkout."
    : "This test confirms that RestockWire can reach your inbox. Real alerts include the product, retailer link and price when available.";
  const action = event ? event.action : item ? `Shop at ${shop}` : "Review your alerts";
  const url = event?.link ?? item?.url ?? settings;
  const footer = "Manage alerts or turn off Pokémon emails";
  const text = [title, message, `${action} — ${url}`, `${footer} — ${settings}`].join("\n\n");
  const html = `<div style="font:16px/1.5 Arial,sans-serif;color:#172237;max-width:540px;margin:24px auto">
    <strong>RestockWire · Pokémon</strong>
    <h2>${escapeHtml(title)}</h2><p>${escapeHtml(message)}</p>
    <a style="background:#173a86;color:white;padding:12px 20px;display:inline-block;border-radius:8px" href="${escapeHtml(url)}">${escapeHtml(action)}</a>
    <p style="font-size:13px;margin-top:28px"><a href="${escapeHtml(settings)}">${footer}</a></p>
  </div>`;
  const kind = event ? "pokemon-event" : alert ? "pokemon-restock" : "pokemon-test";
  // Use the same provider key across retries, including recovery after a
  // successful send followed by a worker restart before the DB acknowledgement.
  try {
    const result = await new Resend(apiKey).emails.send(
      { from: env.alertsFrom(), to, replyTo: SUPPORT_REPLY_TO, subject, text, html, tags: [{ name: "kind", value: kind }] },
      { idempotencyKey: `restockwire-${kind}/${key}`, signal: AbortSignal.timeout(6000) },
    );
    if (result.data?.id) return result.data.id;
    if (result.error?.statusCode === 429)
      throw new PokemonMailError(Math.min(120, Math.max(1, Number(result.headers?.["retry-after"]) || 20)));
  } catch (error) {
    // Provider errors can include recipient details. Only expose the backoff.
    if (error instanceof PokemonMailError) throw error;
  }
  throw new PokemonMailError();
}

export function sendPokemonEventEmail(to: string, notice: Notice, id: string) {
  return send(to, id, undefined, notice);
}

export function sendPokemonTestEmail(to: string, key: string) {
  return send(to, key);
}

export function sendPokemonAlertEmail(to: string, listing: Listing, price: number | null, id: string) {
  return send(to, id, { listing, price });
}

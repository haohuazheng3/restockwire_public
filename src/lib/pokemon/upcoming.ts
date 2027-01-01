import type { Listing } from "./catalog";
import type { RetailEvent } from "./events";
import { blockedOrder, matchesListingTitle, vendorProblem, type VendorRow } from "./signals";

// Only signals from an exact catalog listing. A release date, shipping estimate,
// sold-out message or a generic site-wide holding page says nothing about entry.
function open(l: Listing, kind: "preorder" | "invitation", price: number | null): RetailEvent {
  return { listing: l.key, kind, price, url: l.url, startsAt: null, endsAt: null };
}
function usd(raw: unknown): number | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const value = String(raw);
  if (!/^\d{1,4}(?:\.\d{1,2})?$/.test(value)) return null;
  return Math.round(Number(value) * 100) || null;
}
function titleMatches(l: Listing, title: string) {
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const name = normalize(title);
  if (!matchesListingTitle(l, title)) return false;
  if (l.product.name === "Tin" && name.includes("minitin")) return false;
  return !/japanese|korean|caseof|multipack|displaycase|pokemoncenter/.test(name);
}

// Only the exact product's buy box counts. Other parts of an Amazon page can
// contain invitation language, disabled controls and unrelated offers.
export function amazonInvitation(l: Listing, html: string): RetailEvent | undefined {
  if (l.store !== "amazon" || !html.includes('id="hdp_notRequested_desktop"')) return;
  const title = /<span\b[^>]*\sid="productTitle"[^>]*>([^<]*)<\/span>/i.exec(html)?.[1];
  const canonical = /<link\b(?=[^>]*\srel="canonical")[^>]*\shref="([^"]+)"/i.exec(html)?.[1];
  if (!title || !titleMatches(l, title) || !canonical || !URL.canParse(canonical)) return;
  const page = new URL(canonical);
  if (page.origin !== "https://www.amazon.com" || !page.pathname.replace(/\/$/, "").endsWith("/dp/" + l.sku)) return;
  const buy = html.indexOf(' id="buybox"');
  if (buy < 0) return;
  const box = html.slice(buy, buy + 40_000);
  function part(id: string, length: number) {
    const start = box.indexOf(' id="' + id + '"');
    if (start < 0) return "";
    const end = box.indexOf(">", start);
    if (end < 0 || !box.slice(start, end).includes(' data-csa-c-asin="' + l.sku + '"')) return "";
    return box.slice(end + 1, end + 1 + length);
  }
  const offer = part("hdp_notRequested_desktop", 6_000);
  const button = part("hdpInviteButton_feature_div", 3_000);
  if (!/id="availability"[^>]*>\s*<span[^>]*>\s*Available by invitation\s*<\/span>/i.test(offer)) return;
  if (
    !/id="hdp-invite-button"[^>]*>[\s\S]{0,900}?id="hdp-invite-button-announce"[^>]*>\s*Request invite\s*<\/span>/i.test(button)
  )
    return;
  const merchant = part("merchantInfoFeature_feature_div", 3_500)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!/^Shipper \/ Seller Amazon\.com(?:\s|$)/i.test(merchant)) return;
  const price = /class="a-offscreen">\s*\$([\d.]+)\s*<\/span>/i.exec(part("corePrice_feature_div", 1_300))?.[1];
  return open(l, "invitation", usd(price));
}

export function upcoming(l: Listing, data: VendorRow | undefined, start: number, now: number): RetailEvent | undefined {
  if (l.store !== "amazon" && l.store !== "walmart") return;
  if (!data || typeof data.title !== "string" || vendorProblem(l, data, start, now)) return;
  if (data.seller && typeof data.seller.name !== "string") return;
  const price = data.price?.currency === "USD" ? usd(data.price.amount) : null;
  if (l.store === "walmart") {
    const offer = data.walmart;
    if (
      offer?.preOrder === true &&
      offer.onlineAvailable === true &&
      offer.thirdPartySeller === false &&
      offer.condition === "New" &&
      /^walmart(?:\.com)?$/i.test(data.seller?.name ?? "") &&
      data.availability?.inStock === true &&
      price &&
      !blockedOrder(data, true)
    )
      return open(l, "preorder", price);
    return;
  }
  const box = data.buybox;
  if (
    data.asin !== l.sku ||
    !box ||
    box.condition !== "NEW" ||
    typeof box.inStock !== "boolean" ||
    box.inStock !== data.availability?.inStock
  )
    return;
  if (data.seller && !/^amazon(?:\.com)?$/i.test(data.seller.name ?? "")) return;
  if (box.availabilityMessage != null && typeof box.availabilityMessage !== "string") return;
  if (data.availability?.message != null && typeof data.availability.message !== "string") return;
  const message = box.availabilityMessage?.trim() ?? "";
  if (
    data.seller &&
    /^available by invitation\.?$/i.test(message) &&
    (!data.availability?.message || data.availability.message.trim() === message)
  )
    return open(l, "invitation", price);
  // Amazon.com also takes orders on a dated offer ("In stock on <date>"): order now, ships later, the same
  // thing a preorder is to a buyer. It never counts as current stock (vendor() keeps that rule); it goes out
  // as a preorder event, one per UTC day (owner, 2026-12-30: these were read and never sent).
  const dated = box.availabilityType === "AVAILABLE_DATE";
  if (
    box.inStock &&
    data.seller &&
    price &&
    typeof box.availabilityType === "string" &&
    (dated || /^pre[_-]?order$/i.test(box.availabilityType)) &&
    !blockedOrder(data, true)
  )
    return dated
      ? { ...open(l, "preorder", price), window: new Date(now).toISOString().slice(0, 10) }
      : open(l, "preorder", price);
}

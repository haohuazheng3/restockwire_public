import type { Listing } from "./catalog";

export const status = {
  available: "In stock online",
  unavailable: "Out of stock online",
  invitation: "Invitation required",
  drawing: "Drawing only",
  preorder: "Preorder only",
  marketplace: "Third-party offer",
  store: "In stores only",
  no_offer: "No featured offer",
  unverified: "Tracking",
  unknown: "Tracking",
};
export type State = keyof typeof status;
export type Reading = { state: State; price: number | null; amazonDated?: true };
export type Stock = Reading & { listing: string; checked_at: Date; last_restock: Date | null; candidate: State; streak: number };
export const empty: Reading = { state: "unknown", price: null };
/**
 * States a public page may keep showing, without a check time, after a check gave no answer.
 * Stock, preorders and entry routes are never carried over.
 */
export const heldStates = ["unavailable", "no_offer", "marketplace"] as const;
export type Held = (typeof heldStates)[number];
export const isHeld = (state: string): state is Held => (heldStates as readonly string[]).includes(state);
/** Public stock rows, with the last confirmed state of each listing that is not for sale. */
export type PublicStock = Map<string, Stock> & { held?: Map<string, Held> };
export function live(r?: Stock, now = Date.now()): Reading {
  if (!r || now - r.checked_at.getTime() > 90000 || r.candidate !== r.state) return empty;
  return r;
}
export function transition(prev: Stock | undefined, next: Reading, now: Date, windowMs = 90000) {
  const continuous = !!prev && now.getTime() - prev.checked_at.getTime() < windowMs;
  const streak = continuous && prev.candidate === next.state ? Math.min(2, prev.streak + 1) : 1;
  const old = continuous ? prev.state : "unknown";
  const state = streak === 2 ? next.state : old;
  const alert = ["unavailable", "store", "invitation", "marketplace", "no_offer", "preorder", "drawing"].includes(old) && state === "available";
  return { state, streak, alert };
}
function signal(state: State, amount?: unknown): Reading {
  const price =
    typeof amount === "number" && Number.isFinite(amount) && amount > 0 && amount < 10000 ? Math.round(amount * 100) : null;
  return { state: state === "available" && !price ? "unverified" : state, price };
}
const standalone = new Set([
  "30th-celebration-binder-collection",
  "phantasmal-flames-booster-bundle",
  "white-flare-elite-trainer-box",
  "ascended-heroes-premium-poster-collection",
]);

export function matchesListingTitle(l: Listing, title: string) {
  const clean = (s: string) => s.toLowerCase().replaceAll("é", "e").replace(/[^a-z0-9]/g, "");
  const t = clean(title);
  // Target names this 151 box after its expansion code. Limit the alias to the verified TCIN.
  if (l.product.id === "151-booster-bundle") {
    if (/display|multipack|caseof|japanese|korean|lotof|packof[2-9]/.test(t)) return false;
    if (l.store === "target" && l.sku === "88897904" && t.endsWith("scarletviolets35boosterbundlebox")) return true;
    return t.includes("151boosterbundle");
  }
  // Target and Walmart leave "Mega" out of this collection's name.
  if (l.product.id === "mega-charizard-x-ex-ultra-premium-collection")
    return t.includes("charizardxexultrapremiumcollection") &&
      !/display|multipack|caseof|lotof|2pack|packof[2-9]|japanese|korean/.test(t);
  if (!t.includes(clean(l.product.series))) return false;
  if (l.product.name === "Booster Display Box") {
    // Target says Booster Display, Amazon adds Box and Walmart says Booster Box. One display holds 36 packs.
    return /boosterdisplay|boosterbox/.test(t) &&
      !/displaycase|boxcase|caseof|lotof|2pack|packof[2-9]|halfbooster|enhanced|boosterbundle|elitetrainerbox|sleeved|blister|buildbattle|buildandbattle/.test(t);
  }
  if (l.product.name === "ex Box" && l.store === "target" && l.variant) {
    // Each TCIN is one Pokémon's box. A swapped, mixed or random design never counts.
    const own = clean(l.variant);
    // Compare the Pokémon's name alone: a mixed listing writes "Mega" once for all three.
    const others = (l.product.variants ?? []).filter((v) => v.name !== l.variant).map((v) => clean(v.name.split(" ").at(-1)!));
    if (!t.includes(own) || others.some((name) => t.includes(name)) || /random|stylesmayvary/.test(t)) return false;
  }
  if (l.product.id === "black-bolt-elite-trainer-box" && t.includes("whiteflare")) return false;
  // One six-pack box. A pair, a case, a set mixed with White Flare or a foreign print is another offer.
  if (
    l.product.id === "black-bolt-booster-bundle" &&
    /whiteflare|display|multipack|caseof|lotof|setof[2-9]|2pack|packof[2-9]|japanese|korean|chinese|pokemoncenter|elitetrainerbox/.test(t)
  )
    return false;
  if (l.product.id === "ascended-heroes-tin") {
    if (/minitin|display|multipack|caseof|lotof|setof[2-9]|2pack|packof[2-9]|japanese|korean|pokemoncenter/.test(t)) return false;
    if (l.store === "target" && l.variant) {
      // Each TCIN is one Pokémon's tin. Target's own page for 1012644666 spells the name "Fraligatr".
      const own = clean(l.variant.split(" ").at(-1)!);
      const spelled = own === "feraligatr" && l.sku === "1012644666" ? [own, "fraligatr"] : [own];
      const others = ["meganium", "feraligatr", "fraligatr", "emboar"].filter((name) => !spelled.includes(name));
      if (!spelled.some((name) => t.includes(name)) || others.some((name) => t.includes(name))) return false;
      if (/random|stylesmayvary/.test(t)) return false;
    }
  }
  if (l.store === "target" && l.product.id === "30th-celebration-ultra-premium-collection") {
    // Both official TCINs are single boxes. Don't accept a swapped design, a pair or a random style.
    const designs = title.match(/\b(?:Day|Night)\b/gi);
    return designs?.length === 1 && designs[0].toLowerCase() === l.variant?.toLowerCase() &&
      t.includes("ultrapremiumcollection") &&
      !/display|multipack|caseof|lotof|2pack|packof[2-9]|japanese|korean|random|stylesmayvary/.test(t);
  }
  if (standalone.has(l.product.id)) {
    if (/display|multipack|caseof|lotof|2pack|packof[2-9]|japanese|korean|pokemoncenter/.test(t)) return false;
    if (t.includes("blackbolt") || (t.includes("boosterbundle") && t.includes("elitetrainerbox"))) return false;
    if (l.product.id === "30th-celebration-binder-collection" && /binderonly|emptybinder|nopacks/.test(t)) return false;
    if (l.product.id === "ascended-heroes-premium-poster-collection") {
      // Walmart misspells "Collection" on this single randomly selected poster.
      if (l.store === "walmart" && l.sku === "19009204107" && t.includes("premiumpostercollcetion")) return true;
      if (l.store === "target" && (!l.variant || !t.includes(clean(l.variant)) || (t.includes("lucario") && t.includes("gardevoir"))))
        return false;
    }
  }
  if (l.store === "costco") {
    if (!/(?:^|\D)2pack/.test(t) || /caseof|japanese|korean|pokemoncenter/.test(t)) return false;
    switch (l.sku) {
      case "2007493":
      case "2007497":
        return t.includes("boosterbundle") && t.includes("elitetrainerbox");
      case "2007501":
        return t.includes("ultrapremiumcollection");
      case "2007495":
        return t.includes("5minitins") && t.includes("5promocards");
      case "2007498":
        // Costco also returns a short title without either character's name.
        return t.includes("figurecollection") && (!t.includes("mew") || /mew(?:and)?mewtwo/.test(t));
      default:
        return false;
    }
  }
  if (l.product.name.includes("Figure"))
    return t.includes("figurecollection") && t.includes("mew") && t.includes("mewtwo") === l.product.name.includes("Mewtwo");
  if (l.product.name === "Tin" && t.includes("minitin")) return false;
  return t.includes(clean(l.product.name));
}
export type VendorRow = {
  id: string;
  status: string;
  title?: string;
  fetchedAt?: string;
  url?: string;
  availability?: { inStock?: boolean; message?: string };
  price?: { currency?: string; amount?: number };
  target?: { tcin?: string; shipping?: { status?: string } };
  costco?: { itemNumber?: string; parent?: string; buyable?: boolean; programTypes?: string[] };
  walmart?: {
    thirdPartySeller?: boolean;
    preOrder?: boolean;
    onlineAvailable?: boolean;
    condition?: string;
    usItemId?: string | number;
    isDE?: boolean;
    showDrawCTA?: boolean;
  };
  seller?: { name?: string };
  buybox?: { inStock?: boolean; availabilityType?: string; availabilityMessage?: string; condition?: string; offerListingId?: string };
  asin?: string;
};
function sameSku(actual: unknown, sku: string) {
  return actual === sku || (typeof actual === "number" && Number.isSafeInteger(actual) && String(actual) === sku);
}

// A product URL can have a description slug, variant or tracking parameters.
// Validate the retailer and the identity in the path, never a SKU in a query.
function matchesVendorUrl(l: Listing, raw: unknown) {
  if (raw == null || l.store === "costco") return true;
  const url = typeof raw === "string" && URL.parse(raw, l.url);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port) return false;
  if (url.hostname.replace(/^www\./, "") !== l.store + ".com") return false;
  const path = url.pathname.replace(/\/$/, "");
  if (l.store === "walmart") return path.startsWith("/ip/") && path.endsWith("/" + l.sku);
  if (l.store === "target") return path.startsWith("/p/") && path.endsWith("/A-" + l.sku);
  return l.store === "amazon" && /\/(?:dp|gp\/product|gp\/aw\/d)\/([^/]+)(?:\/ref=[^/]*)?$/.exec(path)?.[1] === l.sku;
}

function wrongEdition(title: string) {
  const t = title.toLowerCase().replaceAll("é", "e").replace(/[^a-z0-9]/g, "");
  return /japanese|korean|pokemoncenter|multipack|caseof\d|emptybox|nopacks|boosterbundledisplay/.test(t) ||
    (t.includes("boosterbundle") && t.includes("elitetrainerbox")) ||
    (/(?:elitetrainerbox|boosterbundle|ultrapremiumcollection|figurecollection)/.test(t) && /(?:^|\D)2pack/.test(t));
}

export function vendorProblem(l: Listing, r: VendorRow | undefined, start: number, now: number) {
  if (!r) return "missing";
  if (!sameSku(r.id, l.sku)) return "identity";
  if (r.status !== "ok") return r.status === "not_found" ? "not_found" : "item_error";
  const at = typeof r.fetchedAt === "string" ? Date.parse(r.fetchedAt) : NaN;
  if (!Number.isFinite(at) || at < start - 250 || at > now + 250 || now - at > 20000) return "timestamp";
  if (!matchesVendorUrl(l, r.url)) return "identity";
  if (l.store === "walmart" && r.walmart?.usItemId != null && !sameSku(r.walmart.usItemId, l.sku)) return "identity";
  if (l.store === "costco" && (String(r.costco?.itemNumber) !== l.sku ||
      String(r.costco?.parent) !== new URL(l.url).pathname.split("/").pop())) return "identity";
  if (typeof r.title !== "string" || !matchesListingTitle(l, r.title) || (l.store !== "costco" && wrongEdition(r.title)))
    return "title";
}

// A positive stock flag alone never overrides contradictory offer text.
// Preorders use a separate opt-in path and must pass the same exclusions.
export function blockedOrder(r: VendorRow, preorder = false) {
  const fields = [r.title, r.availability?.message, r.buybox?.availabilityMessage];
  if (fields.some((f) => f != null && typeof f !== "string")) return true;
  const text = fields.join(" ").replace(/[\s_–—-]+/g, " ");
  return (!preorder && /\bpre ?orders?\b/i.test(text)) ||
    /\b(?:draw(?:ing)?|raffle|queue|invitation|invite|enter to win|waiting room|back ?order(?:ed)?|coming soon|closed)\b/i.test(text) ||
    /\b(?:unavailable|out of stock|sold out|not (?:yet )?(?:available|in stock|for sale)|no longer available|no featured offers?)\b/i.test(text) ||
    /\b(?:(?:in )?stores? only|pickup only|pick up only|not sold online|cannot be shipped|ships? to store only)\b/i.test(text) ||
    r.walmart?.isDE === true || r.walmart?.showDrawCTA === true;
}

export function vendor(l: Listing, r: VendorRow | undefined, start: number, now: number): Reading {
  if (!r || vendorProblem(l, r, start, now)) return empty;
  const price = r.price?.currency === "USD" ? r.price.amount : undefined;
  const stock = r.availability?.inStock;
  if (typeof stock !== "boolean") return empty;
  const seller = r.seller?.name;
  if (seller != null && (typeof seller !== "string" || !seller.trim())) return signal("unverified");
  if (l.store === "amazon") {
    const box = r.buybox;
    if (r.asin !== l.sku || !box || stock !== box.inStock) return empty;
    if (typeof box.availabilityMessage === "string" && /^available by invitation\.?$/i.test(box.availabilityMessage.trim()))
      return signal("invitation");
    if (!stock) return box.availabilityType === "OUT_OF_STOCK" ? signal("no_offer") : empty;
    if (!seller || box.condition !== "NEW") return signal("unverified");
    if (!/^amazon(?:\.com)?$/i.test(seller.trim())) return signal("marketplace");
    // Keep a recent negative baseline through a dated Amazon offer. A
    // delivery date alone is never current stock or a preorder alert.
    if (box.availabilityType === "AVAILABLE_DATE" && !blockedOrder(r) && signal("available", price).price)
      return { state: "unverified", price: null, amazonDated: true };
    // Lite can omit availabilityType. When supplied it must describe a current offer.
    if ((box.availabilityType != null && !["IN_STOCK", "IN_STOCK_SCARCE", "LIMITED_STOCK", "AVAILABLE"].includes(box.availabilityType)) ||
        blockedOrder(r)) return signal("unverified");
    return signal("available", price);
  }
  if (l.store === "target") {
    if (!sameSku(r.target?.tcin, l.sku)) return empty;
    const ship = r.target?.shipping?.status;
    if (ship === "OUT_OF_STOCK") return signal("unavailable", price);
    if (!stock || !["IN_STOCK", "LIMITED_STOCK"].includes(ship || "")) return empty;
    if (seller && !/^target(?:\.com)?$/i.test(seller.trim())) return signal("marketplace", price);
    if (blockedOrder(r)) return signal("unverified");
    return signal("available", price);
  }
  if (l.store === "walmart") {
    const offer = r.walmart;
    if (offer?.thirdPartySeller === true || (seller && !/^walmart(?:\.com)?$/i.test(seller.trim())))
      return signal("marketplace");
    if (offer?.thirdPartySeller !== false || offer.preOrder ||
        (offer.onlineAvailable !== undefined && offer.onlineAvailable !== stock) ||
        (stock && offer.condition !== undefined && (typeof offer.condition !== "string" || !/^new$/i.test(offer.condition))) ||
        (stock && blockedOrder(r))) return signal("unverified");
  } else if (l.store === "costco") {
    // The membership catalog's buyable flag can remain true even when sold out.
    // A waiting room, a warehouse offer or a preorder is never a shipping restock.
    if (!Array.isArray(r.costco?.programTypes) || !r.costco.programTypes.includes("ShipIt")) return empty;
    if (stock && r.costco.buyable !== true) return empty;
    const message = r.availability?.message;
    if (typeof message !== "string" || message.trim().toLowerCase() !== (stock ? "in stock" : "out of stock") ||
        /\b(?:queue|waiting room|raffle|pre.?order|back.?order)\b/i.test(r.title ?? "")) return signal("unverified");
  } else return empty;
  return signal(stock ? "available" : "unavailable", price);
}

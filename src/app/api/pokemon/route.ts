import { NextResponse } from "next/server";
import { ensureUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { membership, saveSelection, paidLimit } from "@/lib/pokemon/store";
import {
  checkout,
  confirmCheckout,
  selectionError,
  isPrice,
  validSelection,
  updatePlan,
  pokemonPortal,
} from "@/lib/pokemon/billing";
import { byId, type Retailer } from "@/lib/pokemon/catalog";
import { decodePriceRule } from "@/lib/pokemon/priceLimits";
import { maxPriceCents, validCaps } from "@/lib/pokemon/options";
import { isExclusionList, validRetailerSelection } from "@/lib/pokemon/retailerFilter";
import { isRouteExclusionList, validRoutes, type AlertRoute } from "@/lib/pokemon/alertRoutes";
import { allowsLocal, maxStores, radii, storeId, type VerifiedArea } from "@/lib/pokemon/local";
import { verifyArea } from "@/lib/pokemon/nearby";
import { z } from "zod";

const price = z.number().int().refine(isPrice);
const existingPrice = z.number().int().refine((usd) => paidLimit(usd) > 0);
const caps = z.record(z.string().min(1).max(120), z.number().int().min(1).max(maxPriceCents)).optional();
const excludedRetailers = z.custom<Retailer[]>(isExclusionList).optional();
const excludedRoutes = z.custom<AlertRoute[]>(isRouteExclusionList).optional();
const nearby = z.strictObject({
  zip: z.string().regex(/^\d{5}$/),
  miles: z.literal(radii),
  stores: z.array(z.string().regex(storeId)).min(1).max(maxStores).optional(),
}).nullable().optional();
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), caps, nearby, excludedRetailers, excludedRoutes, ids: z.array(z.string().max(120)).max(20) }),
  z.object({
    action: z.literal("checkout"),
    nearby,
    caps,
    limits: z.string().min(1).max(32).optional(),
    excludedRetailers,
    excludedRoutes,
    emailEnabled: z.boolean().optional(),
    eventsEnabled: z.boolean().optional(),
    usd: price,
    add: z.string().min(1).max(120).optional(),
    ids: z.array(z.string().min(1).max(120)).min(1).max(20).optional(),
  }),
  z.object({
    action: z.literal("change"),
    usd: price,
    from: z.object({ usd: existingPrice, next: existingPrice.nullable(), until: z.number().int() }),
  }),
  z.object({ action: z.enum(["cancel", "resume", "invoices", "confirm"]) }),
]);
const err = (error: string, status = 400) => NextResponse.json({ error }, { status });
export async function POST(req: Request) {
  if (req.headers.get("origin") !== new URL(req.url).origin || !req.headers.get("content-type")?.startsWith("application/json"))
    return err("Invalid origin", 403);
  const user = await ensureUser();
  if (!user) return err("Sign in to manage alerts.", 401);
  if (!(await rateLimit("pokemon:" + user.id, 30, 60000))) return err("Please wait a moment.", 429);
  const result = body.safeParse(await req.json().catch(() => null));
  if (!result.success) return err("Check your selection.");
  const input = result.data;
  try {
    if (input.action === "confirm") {
      const { limit } = await membership(user.id);
      return NextResponse.json({ active: limit > 0 || (await confirmCheckout(user.id)) });
    }
    if (
      (input.action === "save" || input.action === "checkout") &&
      input.excludedRetailers?.length &&
      (!input.ids || !validRetailerSelection(input.ids, input.excludedRetailers))
    )
      return err("Keep at least one retailer for each product.");
    let area: VerifiedArea | null | undefined;
    if (input.action === "save" || input.action === "checkout") {
      if (input.nearby === null) area = null;
      if (input.nearby) {
        if (!input.ids || !allowsLocal(input.ids, input.excludedRetailers) ||
            (input.action === "checkout" && !input.excludedRoutes))
          return err("Choose the Costco Mini Tins bundle for in-store alerts.");
        area = await verifyArea(input.nearby);
        if (!area) return err("No Costco stores near this ZIP. Check your ZIP and ticked stores.");
      }
    }
    if (input.action === "checkout" && input.excludedRoutes !== undefined &&
        (!input.ids || !validRoutes(input.ids, input.excludedRetailers, input.excludedRoutes, !!area)))
      return err("Choose a matching alert type and retailer for each product.");
    if (input.action === "save") {
      if (!validCaps(input.ids, input.caps ?? {})) return err("Check the price limits for your selected products.");
      if (input.ids.some((id) => !byId.has(id)) || !(await saveSelection(user.id, input.ids, input.caps, input.excludedRetailers, input.excludedRoutes, area)))
        return err("Check your plan and your product limit.", 403);
    } else if (input.action === "checkout") {
      const selected = input.ids ?? input.add;
      if (!validCaps(input.ids ?? [], input.caps ?? {}) || (!input.ids && (input.emailEnabled || input.eventsEnabled)))
        return err("Check your alert options.");
      if ((input.ids && input.add) || !validSelection(input.usd, selected)) return err("Check your selected products and plan.");
      if (input.limits && (!input.ids || !decodePriceRule(input.ids, input.caps ?? {}, input.limits)))
        return err("Review your price limits.");
      // Checkout opens on the selection alone, whatever the poller last read.
      const problem = selectionError(input.usd, selected, input.excludedRetailers, input.excludedRoutes, !!area);
      if (problem) return err(problem);
      const url = await checkout(user, input.usd, selected, {
        caps: input.caps ?? {},
        nearby: area,
        limits: input.limits,
        // Never "off" from a client: email is on for every member (owner, 2026-12-29).
        emailEnabled: input.emailEnabled || undefined,
        eventsEnabled: input.eventsEnabled,
        excludedRetailers: input.excludedRetailers,
        excludedRoutes: input.excludedRoutes,
      });
      if (!url) return err("You already have a Pokémon subscription. Refresh the page.", 409);
      return NextResponse.json({ url });
    } else {
      const { sub } = await membership(user.id);
      if (!sub) return err("No Pokémon subscription found.", 409);
      if (input.action === "invoices") {
        return NextResponse.json({ url: await pokemonPortal(sub.customer) });
      }
      // An open tab may still describe a no-charge downgrade after a renewal or another plan change.
      if (
        input.action === "change" &&
        (input.from.usd !== sub.usd || input.from.next !== sub.next_usd || input.from.until !== sub.until_at.getTime())
      ) {
        return err("Your plan changed. Refresh and review the new terms before confirming.", 409);
      }
      if (input.action === "change" && input.usd > sub.usd) {
        if (sub.next_usd) return err("Choose Keep plan before upgrading.", 409);
      }
      await updatePlan(user.id, sub, input.action, "usd" in input ? input.usd : undefined);
    }
    return NextResponse.json({ ok: true });
  } catch {
    return err("Could not confirm the update. Refresh to check your plan before retrying.", 502);
  }
}

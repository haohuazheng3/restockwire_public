import { type Model, type Route, type Seller, models, routes, sellers } from "@/lib/gpu/catalog";
import { type Rules, defaults, validRules } from "@/lib/gpu/rules";

// What the graphics card setup opens with: the draft this browser kept, or the seeds of the link that was tapped.
// No React and no storage in here, so the rules can be tested as they are.
export type Step = 1 | 2 | 3;
export type Draft = { r: Rules; step: Step; focus?: Model; shop?: Seller; method?: Route };
/** A draft is picked up for four hours: long enough for a mail app or the Stripe page to sit in front. */
export const draftLife = 4 * 3600_000;

/** The draft as it is kept between page loads. */
export function pack(draft: Pick<Draft, "r" | "step" | "focus">, now = Date.now()) {
  return JSON.stringify({ at: now, r: draft.r, step: draft.step, focus: draft.focus });
}
/**
 * `?setup=resume` picks the kept draft up again. Anything else starts fresh: `model` ticks one card and lists it
 * first. `shop` and `method` say which retailer or alert type the link stood next to. They are kept for the
 * records only: the setup asks for cards and a price limit, and every retailer and alert type is included.
 */
export function start(query: string, kept?: string | null, now = Date.now()): Draft {
  const q = new URLSearchParams(query);
  if (q.get("setup") === "resume" && kept) {
    try {
      const saved = JSON.parse(kept);
      if (saved?.at > now - draftLife && validRules(saved.r) && [1, 2, 3].includes(saved.step))
        return { r: saved.r, step: saved.step, focus: models.find((m) => m === saved.focus) };
    } catch {}
  }
  const focus = models.find((m) => m === q.get("model"));
  return {
    r: defaults(focus ? [focus] : []),
    step: 1,
    focus,
    shop: sellers.find((s) => s === q.get("shop")),
    method: routes.find((k) => k === q.get("method")),
  };
}

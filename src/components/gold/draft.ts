import { type Group, groups } from "@/lib/gold/catalog";
import { type Rules, defaults, validRules } from "@/lib/gold/rules";

// What the gold setup opens with: the draft this browser kept, or the seed of the link that was tapped.
// No React and no storage in here, so the rules can be tested as they are.
export type Step = 1 | 2 | 3;
export type Draft = { r: Rules; step: Step; focus?: Group };
/** A draft is picked up for four hours: long enough for a mail app or the Stripe page to sit in front. */
export const draftLife = 4 * 3600_000;

/** The draft as it is kept between page loads. */
export function pack(draft: Pick<Draft, "r" | "step" | "focus">, now = Date.now()) {
  return JSON.stringify({ at: now, r: draft.r, step: draft.step, focus: draft.focus });
}
/** `?setup=resume` picks the kept draft up again. Anything else starts fresh: `group` ticks one group and lists it first. */
export function start(query: string, kept?: string | null, now = Date.now()): Draft {
  const q = new URLSearchParams(query);
  if (q.get("setup") === "resume" && kept) {
    try {
      const saved = JSON.parse(kept);
      const r = saved?.r;
      if (saved?.at > now - draftLife && validRules(r) && [1, 2, 3].includes(saved.step))
        return { r, step: saved.step, focus: groups.find((g) => g === saved.focus) };
    } catch {}
  }
  const focus = groups.find((g) => g === q.get("group"));
  return { r: defaults(focus ? [focus] : []), step: 1, focus };
}

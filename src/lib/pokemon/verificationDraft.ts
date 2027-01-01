import { SIGNIN_RESUME_MS } from "../signInResume";
import { parseSelection, selectionUrl } from "./draft";
import { areaOnly } from "./local";
import { plans } from "./catalog";
import type { SetupState } from "./setup";

const key = "rw:verification:selection";
type Context = { path: string; modal: boolean; expected?: string };

// Tab-local only. Validate the exact selection against today's catalog; ignore
// arbitrary fields, account IDs, query strings and warehouse lists. The plan picked
// before the code was sent is kept only as one of today's prices that covers the picks,
// so a tab the phone reloaded returns to the code entry instead of the plan list.
export function parseVerificationDraft(raw: string | null, context: Context, now = Date.now()) {
  try {
    if (!raw || raw.length > 8192) return;
    const record = JSON.parse(raw);
    if (record?.path !== context.path || record.modal !== context.modal ||
        !Number.isFinite(record.at) || record.at > now || now - record.at >= SIGNIN_RESUME_MS) return;
    const state = parseSelection(record.href, true);
    const nearby = areaOnly(record.nearby);
    if (!state || !!state.local !== !!nearby) return;
    const href = selectionUrl(state);
    if (context.expected !== undefined && href !== context.expected) return;
    const usd = plans.find(p => p.usd === record.usd && p.limit >= state.ids.length)?.usd ?? 0;
    return { href, state: { ...state, nearby, usd }, at: record.at as number };
  } catch { return; }
}

export function clearVerificationDraft() {
  try { sessionStorage.removeItem(key); } catch { /* private browsing */ }
}

export function readVerificationDraft(modal: boolean, expected?: string) {
  try {
    const saved = parseVerificationDraft(sessionStorage.getItem(key), { path: location.pathname, modal, expected });
    if (!saved) clearVerificationDraft();
    return saved;
  } catch { return; }
}

export function rememberVerificationDraft(state: SetupState, modal: boolean, renew = false) {
  try {
    const href = selectionUrl(state);
    const path = location.pathname;
    const nearby = areaOnly(state.nearby);
    if (state.step !== 3 || !parseSelection(href) || (!!state.local !== !!nearby)) return;
    const prior = !renew && readVerificationDraft(modal, href);
    const at = prior ? prior.at : Date.now();
    sessionStorage.setItem(key, JSON.stringify({ path, href, nearby, modal, at, usd: state.usd }));
    return window.setTimeout(() => {
      const saved = parseVerificationDraft(sessionStorage.getItem(key), { path, modal }, at);
      if (saved?.at === at && saved.href === href) clearVerificationDraft();
    }, Math.max(0, at + SIGNIN_RESUME_MS - Date.now()));
  } catch { return; }
}

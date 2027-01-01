import type { AlertSet } from "./alertSet";

const key = "alerts:retry-load";
const maxAge = 120_000;
type ReturnTo = { href: string; set?: AlertSet };

// A manual SDK reload is not a code request. No address, code, account,
// payment or session token belongs in this short-lived return address.
function safeHref(raw: unknown): raw is string {
  return typeof raw === "string" && raw.length <= 4096 && /^\/(?!\/)/.test(raw) &&
    !/[\\\s\u0000-\u001f]/.test(raw) && !/(?:[?&])(?:email|code|ticket|token|password|zip)=/i.test(raw);
}

export function rememberSignInRetry(href: string | null, set?: AlertSet, now = Date.now()) {
  try {
    clearSignInRetry();
    if (!safeHref(href)) return;
    sessionStorage.setItem(key, JSON.stringify({ page: location.pathname, at: now, href, set }));
  } catch { /* reload is still available */ }
}

export function readSignInRetry(now = Date.now()): ReturnTo | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    const value = JSON.parse(raw);
    if (value?.page !== location.pathname || !safeHref(value?.href) || !Number.isFinite(value.at) ||
        now < value.at || now - value.at >= maxAge) {
      clearSignInRetry();
      return;
    }
    const phone = (p: AlertSet["phones"][number]) => p && typeof p.model === "string" &&
      typeof p.storage === "string" && typeof p.color === "string";
    const set = value.set && Array.isArray(value.set.phones) && Array.isArray(value.set.stores) ? {
      phones: value.set.phones.filter(phone).map(({ model, storage, color }: AlertSet["phones"][number]) => ({ model, storage, color })),
      stores: value.set.stores.filter((s: unknown) => typeof s === "string"),
    } : undefined;
    return { href: value.href, set };
  } catch { clearSignInRetry(); return; }
}

export function clearSignInRetry() {
  try { sessionStorage.removeItem(key); } catch { /* storage may be blocked */ }
}

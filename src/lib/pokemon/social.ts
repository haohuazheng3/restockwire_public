// Only login providers enabled for this Clerk instance. A connection that is
// enabled just for account linking must never appear as a sign-in option.
export const socialNames = { oauth_google: "Google", oauth_apple: "Apple" } as const;
export type PokemonProvider = keyof typeof socialNames;

export function availableProviders(data: unknown) {
  const social = (data as { user_settings?: { social?: Record<string, {
    enabled?: boolean; authenticatable?: boolean; strategy?: string;
  }> } } | null)?.user_settings?.social;
  return (Object.keys(socialNames) as PokemonProvider[]).filter((strategy) => {
    const p = social?.[strategy];
    return p?.enabled === true && p.authenticatable === true && (!p.strategy || p.strategy === strategy);
  });
}

const draftKeys = new Set(["step", "picks", "series", "format", "focus", "add", "msrp", "plan", "caps", "limits", "events", "mail", "exclude", "cancelled", "checkout"]);

// Never accept a redirect target supplied by the provider or a nested URL.
// The existing setup page validates the actual products, price caps and plan.
export function socialDestination(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 4096 || !/^\/(?:pokemon\/setup|account\/pokemon)(?:\?|$)/.test(value)
    || /[\s#\\]/.test(value)) return null;
  const { pathname, searchParams } = new URL(value, "https://restockwire.com");
  for (const [key, item] of searchParams) {
    if (!draftKeys.has(key) || searchParams.getAll(key).length !== 1) return null;
    if (key === "focus" ? !/^[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(item) : !/^[a-z0-9.,-]+$/.test(item)) return null;
    if ((key === "checkout" && item !== "cancelled") || (key === "cancelled" && item !== "1")) return null;
  }
  return pathname + (searchParams.size ? "?" + searchParams.toString() : "");
}

const key = "rw:pokemon:sso";
export function startSocialLogin(next: string, provider: PokemonProvider) {
  const destination = socialDestination(next);
  if (!destination) throw new Error("Invalid Pokémon sign-in destination");
  const flow = crypto.randomUUID();
  // Keep the draft out of provider URLs and bind the return to this tab.
  sessionStorage.setItem(key, JSON.stringify({ next: destination, flow, provider, created: Date.now() }));
  return "/pokemon/sso-callback?flow=" + flow;
}

export function readSocialLogin(flow: string) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || "null");
    if (!flow || !saved || saved.flow !== flow || !Object.hasOwn(socialNames, saved.provider)) return null;
    const age = Date.now() - saved.created;
    if (!Number.isFinite(age) || age < 0 || age > 10 * 60_000) return null;
    const next = socialDestination(saved.next);
    return next ? { next, provider: saved.provider as PokemonProvider } : null;
  } catch {
    return null;
  }
}

export function endSocialLogin() {
  try { sessionStorage.removeItem(key); } catch { /* storage may be blocked */ }
}

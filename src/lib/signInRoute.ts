/** Only a generic sign-in chooses a dashboard. A specific in-site destination always wins. */
export function afterSignInPath({ next, paid, pokemonOnly = false }: {
  next?: string | null; home: string; paid: boolean; pokemonOnly?: boolean;
}): string {
  // Browsers treat backslashes as separators and strip tabs and newlines when navigating.
  const safe = next?.startsWith("/") && !next.startsWith("//") && !/[\\\t\r\n]/.test(next) ? next : null;
  if (safe && safe !== "/account") return safe;
  if (pokemonOnly) return "/account/pokemon";
  if (paid) return "/account";
  return "/account/pokemon";
}

/** Clerk's `__client_uat` cookie (readable by scripts): 0 when signed out, a timestamp when signed in. */
export function signedInFromCookie(cookie: string): boolean {
  return [...cookie.matchAll(/(?:^|;\s*)__client_uat(?:_[^=]*)?=(\d+)/g)].some((m) => Number(m[1]) > 0);
}

// Only fixed labels leave the page. FlowGlance already joins the later setup,
// sign-in and verified purchase events using its consent-controlled visitor ID.
const assistants = [
  ["chatgpt", "chatgpt.com", "openai.com"],
  ["perplexity", "perplexity.ai"],
  ["claude", "claude.ai"],
  ["copilot", "copilot.microsoft.com"],
  ["gemini", "gemini.google.com"],
  ["grok", "grok.com"],
  ["deepseek", "deepseek.com"],
  ["you", "you.com"],
] as const;

export function aiReferral(search: string, referrer: string) {
  const tag = new URLSearchParams(search).get("utm_source")?.trim().toLowerCase();
  if (tag) {
    const match = assistants.find((group) => group.some((alias) => alias === tag));
    if (match) return { source: match[0], signal: "utm" };
  }
  if (!referrer) return;
  try {
    const { hostname, protocol } = new URL(referrer);
    if (protocol !== "https:" && protocol !== "http:") return;
    const match = assistants.find(([, ...hosts]) => hosts.some((h) => hostname === h || hostname.endsWith("." + h)));
    if (match) return { source: match[0], signal: "referrer" };
  } catch {
    // Unparseable referrers provide no signal.
  }
}

export function setupClick(url: Pick<URL, "origin" | "pathname" | "search">, origin: string) {
  if (url.origin !== origin || url.pathname !== "/pokemon/setup") return;
  const params = new URLSearchParams(url.search);
  return {
    productLink: params.has("add"),
    focused: params.has("focus"),
    msrp: params.get("msrp") === "1",
  };
}

export function authMode(session: string, signUp?: string | null, signIn?: string | null) {
  // A successful provider return by itself is not proof of a new account.
  if (session && session === signUp) return "signup";
  if (session && session === signIn) return "signin";
  return "unknown";
}

// An already-completed checkout can send the customer back to their account.
// That redirect alone is neither a new trip to Stripe nor proof of payment.
export function goesToStripe(href: string) {
  try {
    return new URL(href).origin === "https://checkout.stripe.com";
  } catch {
    return false;
  }
}

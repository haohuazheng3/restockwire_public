import type { MetadataRoute } from "next";

const PRIVATE = ["/admin", "/account", "/api/", "/checkout/", "/phone-alerts", "/pokemon/sso-callback"];
/**
 * Search, answer-engine and AI crawlers named on purpose, with exactly the rules of "*" (a named group replaces "*"
 * for that agent, so the rules are repeated, once, for all of them).
 */
export const NAMED_AGENTS = [
  "Googlebot", "Googlebot-Image", "Google-InspectionTool", "Bingbot", "BingPreview",
  "GPTBot", "OAI-SearchBot", "ChatGPT-User", "OAI-AdsBot",
  "ClaudeBot", "Claude-SearchBot", "Claude-User", "anthropic-ai",
  "PerplexityBot", "Perplexity-User",
  "Google-Extended", "Google-NotebookLM", "Google-CloudVertexBot", "Applebot", "Applebot-Extended",
  "DuckAssistBot", "Amazonbot", "meta-externalagent", "meta-externalfetcher", "FacebookBot",
  "MistralAI-User", "YouBot", "Bytespider", "cohere-ai", "cohere-training-data-crawler",
  "CCBot", "AI2Bot", "Diffbot", "PanguBot", "Timpibot", "omgili",
];

export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "https://restockwire.com";
  const indexable = process.env.NEXT_PUBLIC_INDEXABLE === "1";
  if (!indexable) return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE },
      { userAgent: NAMED_AGENTS, allow: "/", disallow: PRIVATE },
    ],
    // The dedicated Pokémon feed also lets us check discovery of this section independently.
    sitemap: [`${base}/sitemap.xml`, `${base}/sitemap-pokemon.xml`, `${base}/sitemap-costco.xml`, `${base}/sitemap-ps5.xml`, `${base}/sitemap-gpu.xml`, `${base}/sitemap-gold.xml`],
    host: base,
  };
}

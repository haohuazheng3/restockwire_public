import type { NextConfig } from "next";
import { pollerCodeHash } from "./poller/codeHash.mjs";
import ps5CityAliases from "./src/lib/ps5/cityAliases.json";

/** What the poller should be running, fingerprinted from this checkout (see poller/codeHash.mjs). */
function pollerCode(): string {
  try { return pollerCodeHash(process.cwd()); } catch { return ""; }
}

/**
 * Which build this is, for a page left open to notice a newer one (components/site/VersionWatch.tsx, /api/version):
 * the commit, which both ways of building know (Vercel's own build, and GitHub Actions' `vercel build`, where
 * Vercel's variables are empty). "" in a local run: the watch then does nothing.
 */
function siteBuild(): string {
  return process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || "";
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingIncludes: { "/api/pokemon": ["./public/zip/*.json"], "/api/pokemon/nearby": ["./public/zip/*.json"],
    "/api/ps5": ["./public/zip/*.json"], "/api/ps5/nearby": ["./public/zip/*.json"], "/api/ps5/search": ["./public/zip/*.json"] },
  // BUILD_AT: the admin board gives the poller host's auto-update a few minutes after a deploy before warning.
  env: { POLLER_CODE_HASH: pollerCode(), BUILD_AT: new Date().toISOString(), SITE_BUILD: siteBuild() },
  poweredByHeader: false,
  // Loaded from node_modules at run time instead of bundled: Node 24 warns about url.parse() (DEP0169) only
  // for callers outside node_modules, and web-push calls it on every send — the bundled copy logged the
  // deprecation as a function error on each cold start.
  serverExternalPackages: ["web-push"],
  images: {
    remotePatterns: [{ protocol: "https", hostname: "rtlimages.apple.com", pathname: "/cmc/dieter/store/**" }],
  },
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
  async redirects() {
    return [
      // Keep edition, store and attribution when two postal spellings share one city guide.
      ...[
        ...Object.entries(ps5CityAliases).map(([from, city]) => [from, from.split("/")[0] + "/" + city]),
        ...["target-3411", "target-3394"].map((store) => ["new-york/new-york-city/" + store, "new-york/new-york/" + store]),
      ].flatMap(([from, to]) => ["", "/:rest+"].map((suffix) => ({
        source: "/ps5/us/stores/" + from + suffix,
        destination: "/ps5/us/stores/" + to + suffix,
        permanent: true,
      }))),
      { source: "/pricing", destination: "/pokemon/pricing", permanent: true },
      // Old retailer and series pages return to their parent. Product links keep the exact edition.
      { source: "/pokemon/us/:section/gamestop", destination: "/pokemon/us/:section", permanent: true },
      { source: "/pokemon/us/:series/:product/gamestop", destination: "/pokemon/us/:series/:product", permanent: true },
      { source: "/pokemon/us/compare/:store-vs-gamestop", destination: "/pokemon/us/compare", permanent: true },
      { source: "/pokemon/us/compare/gamestop-vs-:store", destination: "/pokemon/us/compare", permanent: true },
      { source: "/pokemon/us/:section/macys", destination: "/pokemon/us/:section", permanent: true },
      { source: "/pokemon/us/:series/:product/macys", destination: "/pokemon/us/:series/:product", permanent: true },
      { source: "/pokemon/us/compare/:store-vs-macys", destination: "/pokemon/us/compare", permanent: true },
      { source: "/pokemon/pricing/2-products", destination: "/pokemon/pricing/5-products", permanent: true },
      { source: "/pokemon/pricing/12-products", destination: "/pokemon/pricing/20-products", permanent: true },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" }, // the store step asks for the location; everything else stays off
        ],
      },
    ];
  },
};

export default nextConfig;

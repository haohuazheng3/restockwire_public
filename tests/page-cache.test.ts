import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { retiredPath, gone, oldLoginHome } from "@/lib/publicSurface";
import { paths } from "@/lib/pokemon/pages";
import { costcoPaths } from "@/lib/pokemon/costcoDirectory";

describe("public route isolation", () => {
  it("retires pickup discovery before rendering including locales and feeds", async () => {
    for (const path of ["/uk", "/ja-jp", "/au/apple-stores", "/jp/in-stock/iphone-duo", "/iphone-duo-restock-alerts",
      "/apple-stores/california", "/in-stock/iphone-18-pro", "/live-map", "/blog/news/article",
      "/when-does-iphone-duo-restock", "/restock-reports", "/stock-check-timing", "/how-restock-alerts-work",
      "/pokemon/help/iphone-duo", "/sitemap-wide.xml", "/sitemap-wide/us-stores.xml", "/%69n-stock/iphone-duo"]) {
      expect(retiredPath(path), path).toBe(true);
    }
    const result = gone(false);
    expect(result.status).toBe(410);
    expect(result.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(await result.text()).toContain('href="/account"');
    expect(await gone(true, true).text()).toBe("");
  });
  it("removes the self-fetch and all public pickup feeds even with query parameters", async () => {
    for (const url of ["/api/page-cache?p=/account", "/api/live?k=x", "/api/map?country=uk", "/api/stock?model=duo", "/api/alert-catalog/us/en"]) {
      const path = new URL(url, "https://restockwire.com").pathname;
      expect(retiredPath(path), path).toBe(true);
      expect(existsSync("src/app" + path + "/route.ts")).toBe(false);
    }
    expect(await gone(true).json()).toEqual({ error: "gone" });
  });
  it("keeps all live routes, installed app auth, billing and the dashboard", () => {
    expect(oldLoginHome("/ja-jp", new URLSearchParams("signin=1&next=/account"))).toBe(true);
    expect(oldLoginHome("/ja-jp/in-stock", new URLSearchParams("signin=1"))).toBe(false);
    for (const path of ["/", "/phone-alerts", "/account", "/account/cancel", "/account/pokemon", "/checkout/success", "/api/health", "/api/watches", "/api/push/subscribe", "/api/pokemon/live", "/api/billing/cancel", "/api/stripe/webhook", "/pokemon/setup", "/pokemon/sso-callback"]) {
      expect(retiredPath(path), path).toBe(false);
    }
    expect([...paths, ...costcoPaths()].filter(retiredPath)).toEqual([]);
  });
});

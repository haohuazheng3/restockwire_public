import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A page left open (above all the Home Screen app) loads a newer deployment on its own (same as the main site's
 * VersionWatch, 2026-11-21: an app sent to the background kept the old screens for days).
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("a page left open gets the new version", () => {
  it("asks which deployment is live and reloads once, only when nothing would be lost", () => {
    const watch = read("src/components/site/VersionWatch.tsx");
    // The id is handed over by the server: Next.js removes <html data-dpl-id> after the page starts, so reading
    // the DOM gives "" and the check would never run (found in Chrome on production, 2026-11-21).
    expect(watch).not.toContain("dataset.dplId");
    expect(watch).toContain("const mine = id;");
    expect(watch).toContain('fetch("/api/version", { cache: "no-store" })');
    expect(watch).toContain('document.querySelector("dialog[open]")');
    expect(watch).toContain("if (sessionStorage.getItem(DONE_KEY) === live) return;");
    expect(watch.match(/window\.location\.reload\(\)/g)?.length).toBe(1);
    expect(read("src/app/layout.tsx")).toContain('<VersionWatch id={process.env.SITE_BUILD ?? ""} />');
    // Asked soon after the app comes back, and every few minutes while it stays open (owner 2026-12-02).
    expect(watch).toContain("const AWAY_MS = 20_000;");
    expect(watch).toContain("const EVERY_MS = 5 * 60_000;");
  });

  it("answers with the build's own id, from the CDN", async () => {
    const route = read("src/app/api/version/route.ts");
    expect(route).toContain('export const dynamic = "force-static";');
    const { GET } = await import("@/app/api/version/route");
    process.env.SITE_BUILD = "0123abc";
    expect(await GET().json()).toEqual({ id: "0123abc" });
    delete process.env.SITE_BUILD;
    expect(await GET().json()).toEqual({ id: "" });
  });

  it("has an id however the site was built: the commit, not Vercel's deployment id", () => {
    // A build made in GitHub Actions has no VERCEL_DEPLOYMENT_ID: /api/version answered {"id":""} on production
    // from 2026-12-01 and no open page (the Home Screen app) noticed a new version until this was found on 12-02.
    const config = read("next.config.ts");
    expect(config).toContain('return process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || "";');
    expect(config).toContain("SITE_BUILD: siteBuild()");
    for (const f of ["src/app/layout.tsx", "src/app/api/version/route.ts"]) expect(read(f), f).not.toMatch(/process\.env\.VERCEL_DEPLOYMENT_ID/);
  });
});

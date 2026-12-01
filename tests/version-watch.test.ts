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
    expect(read("src/app/layout.tsx")).toContain('<VersionWatch id={process.env.VERCEL_DEPLOYMENT_ID ?? ""} />');
  });

  it("answers with the deployment's own id, from the CDN", async () => {
    const route = read("src/app/api/version/route.ts");
    expect(route).toContain('export const dynamic = "force-static";');
    const { GET } = await import("@/app/api/version/route");
    process.env.VERCEL_DEPLOYMENT_ID = "dpl_test123";
    expect(await GET().json()).toEqual({ id: "dpl_test123" });
    delete process.env.VERCEL_DEPLOYMENT_ID;
    expect(await GET().json()).toEqual({ id: "" });
  });
});

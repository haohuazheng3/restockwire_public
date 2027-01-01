import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cadence, fastChecks, fastChecksTag, fastSeconds, intervals } from "@/lib/ps5/catalog";
import { guides } from "@/lib/ps5/buyer";
import { psLinks } from "@/lib/ps5/seo";

// The owner, 2026-12-30: Target online runs every 5 seconds for members, and every PS5 page and screen carries one
// statement of speed. No page prints the interval of one retailer or route.
describe("PS5 speed statement", () => {
  it("checks Target online every 5 seconds for members and derives the statement from the fastest lane", () => {
    expect(cadence.target).toEqual({ regular: 30, paid: 5 });
    expect(intervals("target", "shipping").paid).toBe(5);
    // The pickup route keeps its own schedule.
    expect(intervals("target", "pickup")).toEqual({ regular: 14400, paid: 60 });
    expect(fastSeconds).toBe(5);
    expect(fastChecksTag).toBe("Checks as fast as 5s");
    expect(fastChecks).toBe("as fast as every 5 seconds");
  });

  it("says it in the guide answer and in the text for AI readers", () => {
    expect(guides["stock-checks"].answer).toContain("checks monitored member listings as fast as every 5 seconds.");
    expect(psLinks(true)).toContain("Monitored member listings are checked as fast as every 5 seconds.");
    expect(psLinks(true) + guides["stock-checks"].answer).not.toMatch(/\d+–\d+ seconds?/);
  });

  it("prints no interval of a single retailer or route in the PS5 pages and screens", () => {
    for (const file of ["Content", "Stock", "Local", "Setup", "Bits"]) {
      const source = readFileSync("src/components/ps5/" + file + ".tsx", "utf8");
      expect(source, file).not.toMatch(/formatRate|Fast online stock checks|\d+-minute|\d+–\d+ seconds?/);
      expect(source, file).not.toMatch(/\{\s*rate\.(regular|paid)\s*\}/);
    }
    const content = readFileSync("src/components/ps5/Content.tsx", "utf8");
    expect(content).toContain("Monitored member listings are checked {fastChecks}.");
    expect(content).toContain("<th>Faster for members</th>");
    expect(readFileSync("src/components/ps5/Setup.tsx", "utf8")).toMatch(/const benefits = \[\s*fastChecksTag,/);
    expect(readFileSync("src/components/ps5/Bits.tsx", "utf8")).toContain('"All three PS5 models", fastChecksTag,');
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fastSeconds as goldSeconds } from "@/lib/gold/catalog";
import { fastSeconds as gpuSeconds } from "@/lib/gpu/catalog";
import { fastSeconds as pokemonSeconds, publicDelayMinutes } from "@/lib/pokemon/guides";
import { watchedMs } from "@/lib/pokemon/cadence";
import { fastSeconds as ps5Seconds } from "@/lib/ps5/catalog";
import { delayMinutes, standardMinutes, tierLine } from "@/lib/tierLine";

const source = (path: string) => readFileSync(path, "utf8");

describe("the two-speed line on section pages", () => {
  it("is one sentence pair with the member figure and the standard figures", () => {
    expect(tierLine(5)).toBe(
      "Members: checks as fast as every 5 seconds, no delay. Standard: about every minute, and may run 5+ minutes behind.",
    );
    expect(standardMinutes).toBe(1);
    expect(tierLine(5)).not.toMatch(/fastest/i);
  });

  it("reads the same in every section", () => {
    expect(new Set([pokemonSeconds, ps5Seconds, gpuSeconds, goldSeconds, watchedMs / 1000])).toEqual(new Set([5]));
    expect(delayMinutes).toBe(publicDelayMinutes);
  });

  it("sits in every section page template, once", () => {
    const once = [
      "src/app/pokemon/[[...parts]]/page.tsx",
      "src/components/pokemon/PokemonLive.tsx",
      "src/components/ps5/Content.tsx",
      "src/components/gpu/Content.tsx",
      "src/components/gold/Content.tsx",
    ];
    for (const path of once) expect(source(path).split("<TierNote ").length - 1, path).toBe(1);
    // The Costco file holds two page templates: the warehouse area page and the item / buying page.
    expect(source("src/app/pokemon/[[...parts]]/Costco.tsx").split("<TierNote ").length - 1).toBe(2);
  });

  it("is in both text files for AI readers", () => {
    for (const path of ["src/app/llms.txt/route.ts", "src/app/llms-full.txt/route.ts"])
      expect(source(path)).toContain("tierLine(fastSeconds)");
  });

  it("has its own small style", () => {
    const css = source("src/app/globals.css");
    expect(css).toContain(".tier-note {");
    expect(css).toContain(".tier-note.is-stacked {");
    expect(source("src/components/site/TierNote.tsx")).toContain('"tier-note is-stacked" : "tier-note"');
  });
});

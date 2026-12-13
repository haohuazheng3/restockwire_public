/**
 * At least one other iPhone stock tracker publishes a 5-second check (re-read 2026-11-09), so RestockWire's 5 s is not
 * the shortest interval around. No copy may call it the fastest / shortest, and the published range other trackers
 * give is "5 seconds to 15 minutes", in every language (the old "8 seconds to 15 minutes" is gone).
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { OTHER_TRACKERS } from "@/lib/plans";
import { DICTS } from "@/lib/i18n/dict/all";
import type { Lang } from "@/lib/i18n/locales";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(tsx?|md)$/.test(f) ? [p] : [];
  });
}

const LANGS: Lang[] = ["en", "ja", "ko", "zh-TW", "zh-HK", "de", "fr", "it", "es", "nl", "sv", "ar"];

/** "Fastest / shortest / no one publishes a shorter …" in the twelve languages, as said of a check interval. */
const SUPERLATIVE =
  /fastest|shortest|shorter interval|quickest|kürzeste|schnellste|plus court|plus rapide|più breve|più rapid|più veloce|más corto|más rápido|kortste|snelste|kortaste|snabbaste|最短|最速|最快|更短|가장 짧|가장 빠|더 짧|أقصر|أسرع/i;

/** Every string a value holds, functions called with sample arguments (pricing has only strings and simple helpers). */
function strings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (typeof v === "function") {
    try {
      return strings((v as (...a: unknown[]) => unknown)("Plus", 10));
    } catch {
      return [];
    }
  }
  if (Array.isArray(v)) return v.flatMap(strings);
  if (v && typeof v === "object") return Object.values(v).flatMap(strings);
  return [];
}

describe("no fastest / shortest interval claim", () => {
  it("OTHER_TRACKERS is the range other trackers publish today", () => {
    expect(OTHER_TRACKERS).toBe("5 seconds to 15 minutes");
    // ja, ar and es parse this shape to write it in their own words.
    expect(OTHER_TRACKERS).toMatch(/^(\d+) seconds? to (\d+) minutes?$/);
  });

  it("no language's pricing dictionary has a `fastest` key or a fastest / shortest claim", () => {
    for (const lang of LANGS) {
      const p = DICTS[lang].account.pricing as Record<string, unknown>;
      expect(Object.keys(p), lang).not.toContain("fastest");
      for (const s of strings(p)) expect(s, `${lang}: ${s.slice(0, 120)}`).not.toMatch(SUPERLATIVE);
    }
  });

  it("each language writes the published range starting at 5 seconds", () => {
    for (const lang of LANGS) {
      const s = String(DICTS[lang].account.pricing.everyFast);
      expect(s, lang).toMatch(/5|٥/);
      expect(s, lang).not.toMatch(/(?<![\d.])8\s?(?:s\b|sec|Sek|seg|sek|秒|초|ثوان)|٨/);
    }
  });

  it("no '8 seconds to 15 minutes' (or a translation of it) is left anywhere in src", () => {
    const EIGHT_TO_15 =
      /8 seconds? to 15|8 Sekunden bis 15|8 secondes à 15|8 secondi e 15|8 segundos a 15|8 seconden tot 15|8 sekunder[–-]15|8 ?秒(?:到|至|〜|から) ?15|8초~15|8 ثوان/;
    const hits = files("src").filter((f) => EIGHT_TO_15.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });

  it("no English page claims RestockWire publishes the shortest interval of any tracker", () => {
    const CLAIM =
      /(?:no|none of the|any) (?:other )?(?:iPhone )?(?:stock )?tracker[^.]{0,60}(?:shorter|faster)|shortest interval|fastest (?:published )?check interval/i;
    const hits = files("src")
      .flatMap((f) => readFileSync(f, "utf8").split("\n").map((l) => [f, l] as const))
      .filter(([, l]) => CLAIM.test(l) && !/tracker-claim\.test|never call|no “fastest tracker,”|no "shortest interval" claim|really the shortest interval around\?/.test(l))
      .map(([f, l]) => `${f}: ${l.trim().slice(0, 160)}`);
    expect(hits).toEqual([]);
  });
});

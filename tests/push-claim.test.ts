/**
 * The ~3 s figure (SPEED.alertSec) runs from a confirmed restock until the push is SENT. When the banner shows on the
 * phone depends on the phone and its connection and is not measured, so no copy may say a confirmed restock "reaches
 * your phone" / "is on your phone" in about 3 s, in any language (docs/voice.md, Facts and policies).
 * Generic "within seconds" lines without the 3 s figure are allowed.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { SPEED, SPEED_LINE, SPEED_PERKS } from "@/lib/plans";
import { DICTS } from "@/lib/i18n/dict/all";
import { notifyText } from "@/lib/i18n/notify";
import type { Lang } from "@/lib/i18n/locales";

/** Every string a value holds, one by one (functions are covered by the file scans above). */
function strings(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(strings);
  if (v && typeof v === "object") return Object.values(v).flatMap(strings);
  return [];
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(tsx?|md)$/.test(f) ? [p] : [];
  });
}

/** The 3-second figure as the copy writes it: "3 s", "3 seconds", "3 Sek.", "3秒", "3초", "3 ثوانٍ", or SPEED.alertSec. */
const THREE = /(?<![\d.])3\s?(?:s\b|sec|Sek|seg|sek|秒|초|ثوان)|alertSec|\{push\}/i;

/** Per language: words that put the push ON the phone (arrival), as opposed to the push going out. */
const ARRIVAL: Record<string, RegExp> = {
  en: /reach(?:es|ing)? (?:your|the|a) phone|(?:is|are|be|lands?) on (?:your|the|a) phone|push lands|to your phone|phone has it|push on your phone|(?:push|alert|it) arrives/i,
  de: /Handy/,
  es: /móvil|llega/,
  fr: /téléphone|tombe/,
  it: /telefono|arriva/,
  ja: /スマートフォン|スマホ|届/,
  ko: /휴대폰|도착|닿/,
  nl: /telefoon|binnen\b/,
  sv: /telefon|\bnår\b|kommer/,
  "zh-hk": /手機|送到|送達/,
  "zh-tw": /手機|送到|送達|推到/,
  ar: /هاتف|يصل|تصل/,
};

/** Sentences (or clauses) of a text that carry both the 3 s figure and an arrival phrase. */
function arrivalClaims(text: string, arrival: RegExp): string[] {
  return text
    .split(/(?<=[.。;；!?！？؛])\s*|\n/)
    .filter((s) => THREE.test(s) && arrival.test(s))
    // Comments that state the rule itself ("never that it reaches your phone") are not claims.
    .filter((s) => !/\b(?:never|not|no)\b[^.]{0,60}(?:reach|phone)/i.test(s));
}

const LANG_DIRS: [string, Lang][] = [
  ["ar", "ar"], ["de", "de"], ["es", "es"], ["fr", "fr"], ["it", "it"], ["ja", "ja"],
  ["ko", "ko"], ["nl", "nl"], ["sv", "sv"], ["zh-hk", "zh-HK"], ["zh-tw", "zh-TW"],
];

describe("the ~3 s figure is the push going out, never its arrival on the phone", () => {
  it("SPEED_LINE and SPEED_PERKS say the push is sent", () => {
    expect(SPEED.alertSec).toBe(3);
    expect(SPEED_LINE).toMatch(/push goes out in about 3 s/);
    expect(SPEED_LINE).not.toMatch(/phone/i);
    expect(SPEED_PERKS.join(" ")).not.toMatch(/phone|reach|arriv/i);
  });

  it("no English page, component, dictionary or e-mail says a confirmed restock reaches the phone in ~3 s", () => {
    const hits = files("src")
      .filter((f) => !/[/\\]cdict[/\\]/.test(f))
      .flatMap((f) => arrivalClaims(readFileSync(f, "utf8"), ARRIVAL.en).map((s) => `${f}: ${s.trim().slice(0, 160)}`));
    expect(hits).toEqual([]);
  });

  it("no other language's page dictionaries or e-mail strings say it either", () => {
    const hits = LANG_DIRS.flatMap(([dir]) => {
      const own = [...files(`src/lib/i18n/dict/${dir}`), `src/lib/i18n/notify/${dir}.ts`];
      return own.flatMap((f) => arrivalClaims(readFileSync(f, "utf8"), ARRIVAL[dir]).map((s) => `${f}: ${s.trim().slice(0, 160)}`));
    });
    expect(hits).toEqual([]);
  });

  it("client dictionaries (alert editor speed line and the rest) say it in no language", () => {
    const hits = [["en", "en"] as [string, Lang], ...LANG_DIRS].flatMap(([dir]) =>
      files(`src/lib/i18n/cdict/${dir}`).flatMap((f) =>
        arrivalClaims(readFileSync(f, "utf8"), ARRIVAL[dir]).map((s) => `${f}: ${s.trim().slice(0, 160)}`)));
    expect(hits).toEqual([]);
  });

  it("each language's pricing tile, perks, checkout line and push nudge mention no phone next to the 3 s", () => {
    for (const [dir, lang] of [["en", "en"] as [string, Lang], ...LANG_DIRS]) {
      const p = DICTS[lang].account.pricing;
      const n = notifyText(lang);
      const texts = [
        p.toPush,
        p.metaDescription,
        ...p.perks,
        n.checkoutSubmit("Plus", 10, SPEED.fastSec, SPEED.checkSec, SPEED.alertSec),
        ...strings(n),
      ];
      for (const t of texts) expect(arrivalClaims(t, ARRIVAL[dir]), `${lang}: ${t.slice(0, 120)}`).toEqual([]);
    }
  });
});

import { describe, expect, it } from "vitest";
import { ALL_CODES } from "@/lib/apple/countries";
import { COUNTRY_NAMES } from "@/lib/i18n/countryNames";
import { LANGS } from "@/lib/i18n/locales";
import { countryLabel } from "@/lib/i18n/places";

// Country names are rendered by client components on the server and again in the browser; Safari's CLDR differs
// from Node's (French: « Türkiye » vs « Turquie »), which threw React #418 on /account. The frozen table must cover
// every language × country so countryLabel never falls back to Intl.
describe("frozen country names", () => {
  it("covers every non-English language and every country", () => {
    for (const lang of LANGS) {
      if (lang === "en") continue;
      for (const cc of ALL_CODES) expect(COUNTRY_NAMES[lang]?.[cc], `${lang}/${cc}`).toBeTruthy();
    }
  });
  it("keeps the server's names (public HTML unchanged)", () => {
    expect(countryLabel("de", "fr")).toBe("Allemagne");
    expect(countryLabel("ch", "fr-CA")).toBe("Suisse");
    expect(countryLabel("hk", "ja")).toBe("香港"); // the short name still wins
    expect(countryLabel("de", "en")).toBe("Germany");
  });
});

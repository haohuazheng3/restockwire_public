/** The email that confirms a cancellation made on the dashboard (2026-11-22). */
import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: () => { throw new Error("not in this test"); }, schema: {} }));
import { cancelledEmail, longDate, SUPPORT_REPLY_TO } from "@/lib/mail/cancelled";
import { CDICTS } from "@/lib/i18n/cdict/all";
import { LANGS } from "@/lib/i18n/locales";

const END = "2026-12-09T13:56:33.000Z";
const URL = "https://restockwire.com/account";

describe("cancellation confirmation email", () => {
  it("says it is cancelled, until when, how to restart, and that it is the written record (English)", () => {
    const m = cancelledEmail("en", "Plus", END, URL);
    expect(m.subject).toBe("RestockWire Plus: cancellation confirmed");
    expect(m.text).toContain("will not renew");
    expect(m.text).toContain("until December 9, 2026");
    expect(m.text).toContain(`"Restart subscription": ${URL}`);
    expect(m.text).toContain("written record of the cancellation");
    expect(m.text.endsWith("— RestockWire")).toBe(true);
  });
  it.each(LANGS)("%s: plan, end date, account link and the dashboard's own restart label, nothing undefined", (lang) => {
    const m = cancelledEmail(lang, "Max", END, URL);
    expect(m.subject).toContain("Max");
    expect(m.subject).toContain("RestockWire");
    expect(m.text).toContain("Max");
    expect(m.text).toContain(longDate(lang, END));
    expect(m.text).toContain(URL);
    expect(m.text).toContain(CDICTS[lang].alerts.plan.resume);
    expect(m.text + m.subject).not.toMatch(/undefined|NaN|\{/);
  });
  it("writes the date the reader's way", () => {
    expect(longDate("de", END)).toBe("9. Dezember 2026");
    expect(longDate("ja", END)).toBe("2026年12月9日");
    expect(longDate("ar", END)).toMatch(/9.*2026/);
  });
  it("leaves out the date lines when Stripe gave no end", () => {
    const m = cancelledEmail("en", "Pro", null, URL);
    expect(m.text).not.toContain("until");
    expect(m.text).not.toContain(URL);
    expect(m.text).toContain("is cancelled");
  });
  it("replies go to the site's own contact address", () => {
    expect(SUPPORT_REPLY_TO).toBe("contact@restockwire.com");
  });
});

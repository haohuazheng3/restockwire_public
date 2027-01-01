import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { emailPlan } from "@/lib/stock/notify";

/**
 * Owner, 2026-12-29: email sits underneath every alert. All members get each restock alert in the inbox, with or
 * without a device, and no switch changes that; push is what a member adds. Recorded as email notifications are only
 * the fallback ones (no device, or the push to that store failed), because a pushed alert already owns its row.
 */
describe("email under every alert", () => {
  const all = ["a", "b", "c"];
  it("without a device: all by email, all recorded", () => {
    expect(emailPlan(all, all)).toEqual({ send: all, record: all });
  });
  it("with a device that took the push: all by email too, none recorded twice", () => {
    expect(emailPlan(all, [])).toEqual({ send: all, record: [] });
  });
  it("one store's push failed: all by email, that store recorded", () => {
    expect(emailPlan(all, ["c"])).toEqual({ send: all, record: ["c"] });
  });
  it("the alert path looks at no device and no switch first, and never records an empty batch", () => {
    const src = readFileSync("src/lib/stock/notify.ts", "utf8");
    expect(src).toContain("const mail = emailPlan(g.hits, byEmail);");
    expect(src).not.toMatch(/emailWithPush|emailToo|hasMobileDevice|phonesQuiet|queueQuietPhoneMail/);
    expect(src).toMatch(/if \(mail\.record\.length\) await record\(mail\.record, "email", "failed"/);
  });
});

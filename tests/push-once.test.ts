/**
 * One alert, one banner. An iPhone on mode 2 gets the banner iOS shows by itself plus, now and then, the quiet
 * receipt companion. The companion closes itself, but on a phone in hand it is seen dropping in after the banner,
 * so it rides along only when a receipt is really owed: never with "Send a test" (the member is holding the phone),
 * and with an alert only when the phone's last confirmation is more than COMPANION_EVERY_MS old.
 * (The notifications card and the cancel button of the same release are covered in tests/push-card.test.ts.)
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { COMPANION_EVERY_MS, companionDue, pushMessagesFor, testPayload, type PushPayload } from "@/lib/push/payload";
import { PHONE_QUIET_AFTER_MS, phoneConfirms } from "@/lib/push/platform";

const ORIGIN = "https://restockwire.com";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
const HOUR = 3600_000;
const now = new Date("2026-12-13T08:18:43Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
/** An installed iPhone app on mode 2, registered a month ago. */
const app = { platform: "ios", standalone: true, userAgent: IPHONE, pushMode: 2, createdAt: ago(30 * 24 * HOUR), lastSentAt: ago(HOUR) };
const alert: PushPayload = { v: 1, kind: "restock", title: "iPhone Duo 512GB Star White", body: "Apple Somerset · Troy, MI", url: "/apple-stores/michigan/troy/somerset?from=push", tag: "restock-w-R055-MK1G4LL-A", at: now.toISOString() };

describe("one banner per alert on an iPhone that gets declarative pushes", () => {
  it("\"Send a test\" is the banner alone, even on a phone that has never confirmed (registered seconds before the test)", () => {
    const fresh = { ...app, createdAt: ago(9_000), lastSentAt: null, lastDeliveredAt: null };
    const list = pushMessagesFor(fresh, testPayload({ now }), "tok", ORIGIN, now);
    expect(list).toHaveLength(1);
    expect(JSON.parse(list[0].body).web_push).toBe(8030); // the banner iOS shows by itself
    expect(list[0].companion).toBeUndefined();
    expect(pushMessagesFor({ ...app, lastDeliveredAt: ago(30 * 24 * HOUR) }, testPayload({ now }), "tok", ORIGIN, now)).toHaveLength(1);
  });

  it("an alert brings the companion only when the last confirmation is older than COMPANION_EVERY_MS", () => {
    const sent = (lastDeliveredAt: Date | null) => pushMessagesFor({ ...app, lastDeliveredAt }, alert, "tok", ORIGIN, now).map((m) => (m.companion ? "companion" : "banner"));
    expect(sent(ago(60_000))).toEqual(["banner"]);
    expect(sent(ago(COMPANION_EVERY_MS))).toEqual(["banner"]);
    expect(sent(ago(COMPANION_EVERY_MS + 1))).toEqual(["banner", "companion"]);
    expect(sent(null)).toEqual(["banner", "companion"]); // never confirmed: the first alert asks
    expect(companionDue({ lastDeliveredAt: ago(60_000) }, { kind: "restock" }, now)).toBe(false);
    expect(companionDue({ lastDeliveredAt: null }, { kind: "test" }, now)).toBe(false);
  });

  it("a companion that brings no receipt is followed by another: every alert asks until one is answered", () => {
    const row = { ...app, lastDeliveredAt: ago(COMPANION_EVERY_MS + HOUR) };
    // Three alerts in a row, none confirmed: last_delivered_at stays where it was.
    for (let i = 0; i < 3; i++) expect(pushMessagesFor(row, alert, "tok", ORIGIN, new Date(now.getTime() + i * 60_000))).toHaveLength(2);
    // The receipt arrives: the next ones are the banner alone.
    expect(pushMessagesFor({ ...row, lastDeliveredAt: now }, alert, "tok", ORIGIN, new Date(now.getTime() + 5 * 60_000))).toHaveLength(1);
  });

  it("banners without a companion do not make a phone look quiet: it is asked again well inside the week", () => {
    expect(COMPANION_EVERY_MS).toBeLessThan(PHONE_QUIET_AFTER_MS / 2);
    // Confirmed two days ago, banner-only alerts ever since: still a phone that confirms.
    expect(phoneConfirms({ platform: "ios", createdAt: app.createdAt, lastSentAt: now, lastDeliveredAt: ago(48 * HOUR) }, now)).toBe(true);
    // From day four every alert carries the companion, so a phone that answers is still "confirming" on day seven.
    expect(companionDue({ lastDeliveredAt: ago(4 * 24 * HOUR) }, alert, now)).toBe(true);
  });

  it("modes 0 and 1 are unchanged, and so is a device that cannot show declarative pushes", () => {
    expect(pushMessagesFor({ ...app, pushMode: 1, lastDeliveredAt: null }, alert, "tok", ORIGIN, now)).toHaveLength(1);
    const classic = pushMessagesFor({ ...app, pushMode: 9, lastDeliveredAt: now }, alert, "tok", ORIGIN, now);
    expect(classic).toHaveLength(1);
    expect(JSON.parse(classic[0].body)).toMatchObject({ kind: "restock", r: "tok" });
    const android = pushMessagesFor({ ...app, platform: "android", lastDeliveredAt: null }, testPayload({ now }), "tok", ORIGIN, now);
    expect(JSON.parse(android[0].body)).toMatchObject({ kind: "test", r: "tok" }); // its test still carries the receipt
  });

  it("every sender goes through pushMessagesFor: the test route, restock alerts, \"Still listed\" reminders", () => {
    expect(readFileSync("src/lib/push/server.ts", "utf8")).toContain("pushMessagesFor(row, payload,");
    // The test route builds its message from testPayload (the graphics card test only swaps title, link and tag).
    const testRoute = readFileSync("src/app/api/push/test/route.ts", "utf8");
    expect(testRoute).toContain("const base = testPayload(");
    expect(testRoute).toContain("sendPushToRows([row], note,");
    expect(readFileSync("src/lib/stock/notify.ts", "utf8")).toContain("sendPushToRows(devices, restockPayload(");
    expect(readFileSync("src/lib/stock/reminders.ts", "utf8")).toContain("sendPushToRows(devices, restockPayload(");
    // The relay and the fast lane send only through notifyRestocks / the reminder loop: no web-push of their own.
    for (const f of ["poller/relay.ts", "poller/fast.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src).not.toMatch(/sendNotification|from "web-push"/);
    }
  });
});

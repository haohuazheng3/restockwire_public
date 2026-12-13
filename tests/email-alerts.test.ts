/**
 * "Alerts by email" on the dashboard (owner, 2026-12-02: 「用户可以手动将这个邮件提醒开启…在 Dashboard 里面设置一个模块」,
 * 「不能让用户觉得是故意不给他开启…像额外功能一样」): which state the card shows, the switch in every language, the flag it
 * saves, and what a restock then sends. Saving and sending run against a real Postgres, an in-memory one (PGlite) with
 * every migration applied; PGlite is not a dependency (see tests/reminders-tick.test.ts), without it that part is skipped:
 *   npm install --no-save @electric-sql/pglite && npx vitest run tests/email-alerts.test.ts
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as schema from "@/lib/db/schema";
import { CDICTS } from "@/lib/i18n/cdict/all";

interface Lite { exec(sql: string): Promise<unknown>; query<T>(sql: string): Promise<{ rows: T[] }> }
const PGLITE = "@electric-sql/pglite";
const lite = await import(/* @vite-ignore */ PGLITE).then((m: { PGlite: new () => Lite }) => new m.PGlite(), () => null);
const pg = lite as Lite;
const pdb = lite ? (await import("drizzle-orm/pglite")).drizzle(lite as never, { schema }) : null;

const ops: string[] = [];
const errors: string[] = [];
const pushes: string[] = []; // user ids a banner went to
const emails: string[] = []; // user names an alert email went to
vi.mock("@/lib/db", async () => ({ db: () => pdb, hasDatabase: () => false, schema: await import("@/lib/db/schema") }));
vi.mock("@/lib/ops", () => ({ logOps: vi.fn(async (_s: string, _level: string, m: string) => { ops.push(m); }) }));
vi.mock("@/lib/errors", async (orig) => ({ ...(await orig<typeof import("@/lib/errors")>()), recordError: vi.fn(async (_s: string, m: string) => { errors.push(m); }) }));
vi.mock("@/lib/push/server", async (orig) => ({
  ...(await orig<typeof import("@/lib/push/server")>()),
  pushConfigured: () => true,
  notifyPushStopped: vi.fn(async () => false),
  sendPushNudge: vi.fn(async () => false),
  sendPushToRows: vi.fn(async (rows: { id: string; userId: string }[]) => { pushes.push(rows[0].userId); return { sent: rows.length, failed: 0, disabled: 0, firstId: rows[0]?.id ?? null, disabledRows: [], errors: [] }; }),
}));
vi.mock("@/lib/mail/resend", async (orig) => ({
  ...(await orig<typeof import("@/lib/mail/resend")>()),
  sendAlertEmail: vi.fn(async (to: string) => { emails.push(to.split("@")[0]); return `re_${emails.length}`; }),
}));
// The switch is a client component: outside a page it has no router and no language provider.
let lang: keyof typeof CDICTS = "en";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("@/components/i18n/LangProvider", () => ({ useT: () => CDICTS[lang], useLang: () => lang, useAppLocale: () => null }));

const { emailAlertState, setEmailAlerts } = await import("@/lib/account/emailAlerts");
const { EmailAlerts } = await import("@/components/account/EmailAlerts");
type State = ReturnType<typeof emailAlertState>;

const read = (p: string) => readFileSync(p, "utf8");
const phone = { platform: "ios" }, tablet = { platform: "android" }, mac = { platform: "desktop" }, odd = { platform: "unknown" };

describe("what the email part says", () => {
  it("is on by the rule while no phone or tablet takes the pushes", () => {
    expect(emailAlertState([], false)).toBe("only");
    expect(emailAlertState([], true)).toBe("only");
    expect(emailAlertState([mac], false)).toBe("computer");
    expect(emailAlertState([mac, odd], true)).toBe("computer");
  });
  it("is the member's own switch once a phone or tablet does", () => {
    expect(emailAlertState([phone], false)).toBe("off");
    expect(emailAlertState([phone], true)).toBe("on");
    expect(emailAlertState([mac, tablet], false)).toBe("off");
    expect(emailAlertState([mac, tablet], true)).toBe("on");
  });
  it("is the same rule the alerts are sent by", () => {
    // notify.ts: emailToo = the member's switch || no phone or tablet; with no device at all email is the fallback.
    expect(read("src/lib/stock/notify.ts")).toContain("const emailToo = g.c.emailWithPush || !hasMobileDevice(devices);");
    expect(read("src/lib/stock/notify.ts")).toContain("emailWithPush: schema.users.emailWithPush");
    expect(read("src/lib/account/emailAlerts.ts")).toContain("if (!hasMobileDevice(active)) return \"computer\";");
  });
});

describe("the switch", () => {
  const html = (state: State, l: keyof typeof CDICTS = "en") => { lang = l; return renderToStaticMarkup(createElement(EmailAlerts, { state, email: "member@example.com" })); };

  it("is off and can be turned on when a phone takes the pushes, offered as an extra", () => {
    const out = html("off");
    expect(out).toContain('role="switch"');
    expect(out).toContain('aria-checked="false"');
    expect(out).not.toMatch(/<button[^>]*role="switch"[^>]*disabled/);
    expect(out).toContain("Optional extra: turn this on and");
    expect(out).toContain("member@example.com");
    expect(out).toContain('data-email-alerts="off"');
  });
  it("is on and can be turned off once the member switched it on", () => {
    const out = html("on");
    expect(out).toContain('aria-checked="true"');
    expect(out).not.toMatch(/<button[^>]*role="switch"[^>]*disabled/);
    expect(out).toContain("gets a copy of each restock alert, alongside the push.");
    expect(out).not.toContain("Optional extra");
  });
  it("shows on, and is not the member's to turn off, while email is the only way or the computer's backup", () => {
    for (const state of ["only", "computer"] as const) {
      const out = html(state);
      expect(out, state).toContain('aria-checked="true"');
      expect(out, state).toMatch(/<button[^>]*role="switch"[^>]*disabled/);
      expect(out, state).toContain("member@example.com");
    }
    expect(html("only")).toContain("With no device taking notifications");
    expect(html("computer")).toContain("A computer shows a push only while awake");
  });
  it("never reads as something held back", () => {
    for (const l of Object.keys(CDICTS)) {
      const d = CDICTS[l as keyof typeof CDICTS].account.channels;
      for (const s of Object.values(d)) expect(s, l).not.toMatch(/\b(paused?|won't|don't|not available|never|unavailable|disabled)\b/i);
    }
  });
  it("is written in every language, with the address in each sentence that names it", () => {
    const en = CDICTS.en.account.channels;
    const langs = Object.keys(CDICTS) as (keyof typeof CDICTS)[];
    expect(langs.length).toBeGreaterThanOrEqual(14);
    for (const l of langs) {
      const d = CDICTS[l].account.channels;
      for (const k of ["offer", "on", "only", "computer"] as const) expect(d[k].match(/\{email\}/g)?.length, `${l} ${k}`).toBe(1);
      for (const k of ["title", "email", "failed"] as const) { expect(d[k].length, `${l} ${k}`).toBeGreaterThan(1); expect(d[k], `${l} ${k}`).not.toContain("{"); }
      // Every language has its own text.
      if (l !== "en") for (const k of ["title", "offer", "on", "only", "computer", "failed", "email"] as const) expect(d[k], `${l} ${k}`).not.toBe(en[k]);
      for (const state of ["off", "on", "only", "computer"] as const) {
        const out = html(state, l);
        expect(out, `${l} ${state}`).toContain("member@example.com");
        expect(out, `${l} ${state}`).not.toContain("{email}");
        expect(out, `${l} ${state}`).toContain(`aria-label="${d.email.replace(/&/g, "&amp;")}"`);
      }
    }
    lang = "en";
  });
});

describe("where it lives on the dashboard", () => {
  const card = read("src/components/push/PushSetup.tsx");
  const page = read("src/app/account/page.tsx");

  it("is the last part of the notifications row, under the device part and the device list", () => {
    expect(page).toContain("const mailState = emailAlertState(pushing, Boolean(row[0]?.emailWithPush));");
    expect(page).toContain('mailOn={mailState !== "off"} mail={<EmailAlerts state={mailState} email={u.email} />}');
    // Since 2026-12-12 the module is a folded row of the dashboard's accordion (PushSetup `row`).
    const rowPart = card.slice(card.indexOf("if (row) {"), card.indexOf("  return (\n    <section"));
    expect(rowPart.indexOf("{children}")).toBeGreaterThan(rowPart.indexOf("{offNote}"));
    expect(rowPart.indexOf('{mail != null && <div className="mt-5 border-t border-line pt-4">{mail}</div>}')).toBeGreaterThan(rowPart.indexOf("{children}"));
    // With the email part the row carries the module's title, and the device part has its own sub-heading.
    expect(rowPart).toContain("title={title ?? (mail == null ? d.title : ch.title)}");
    expect(rowPart).toContain("{ch.device}<StatusPill status={pill} d={d} />");
    // Folded, one pill per way an alert arrives.
    expect(rowPart).toContain("{mailOn ? d.pill.on : d.pill.ready}");
  });
  it("no longer has the device part say what email does", () => {
    expect(card).not.toContain("onEmail");
    expect(card).not.toContain("EmailMode");
    for (const l of readdirSync("src/lib/i18n/cdict")) {
      if (l.endsWith(".ts")) continue;
      expect(read(`src/lib/i18n/cdict/${l}/account.ts`), l).not.toMatch(/onEmail(Too)?:/);
    }
  });
  it("is not said the main site's way", () => {
    // docs/voice.md: the code is shared, the words are not.
    const en = Object.values(CDICTS.en.account.channels).join(" ");
    for (const theirs of ["Notifications & email", "Want them in your inbox as well?", "Every restock alert is also emailed to", "That didn't save"]) expect(en).not.toContain(theirs);
  });
});

/* ------------------------------------------------------------------ against a real database */

const T0 = new Date("2026-12-02T15:00:00Z");
const at = (m: number) => new Date(T0.getTime() + m * 60_000);
const iso = (d: Date) => `'${d.toISOString()}'`;
const PART = "MK1G4LL/A"; // iPhone Duo 512GB Star White
const STORES = ["R041", "R055", "R132"];
let nextEvent = 500;

/** One restock of 512GB Star White at a store, as the poller reports it: who got the banner, who the email. */
async function restock(store: string, when: Date) {
  const { notifyRestocks } = await import("@/lib/stock/notify");
  pushes.length = 0; emails.length = 0;
  await pg.exec(`update store_sku_status set status = 'available', pending_status = null where store_number = '${store}'`);
  await notifyRestocks([{ storeNumber: store, partNumber: PART, kind: "restock", quote: "Available Today", firstSeen: false, at: when }], [++nextEvent], when);
  return { pushed: [...new Set(pushes)].sort(), emailed: [...emails].sort() };
}

describe.skipIf(!lite)("the member's choice, saved and then sent by", () => {
  const members = ["phone", "both", "nodevice"];
  beforeAll(async () => {
    const dir = new URL("../drizzle/", import.meta.url);
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
      try { await pg.exec(readFileSync(new URL(f, dir), "utf8").replaceAll("--> statement-breakpoint", "")); }
      catch (e) { throw new Error(`${f}: ${(e as Error).message}`); }
    }
    await pg.exec(`
      insert into users (id, email) values ${members.map((m) => `('${m}','${m}@example.com')`).join(",")};
      insert into subscriptions (id, user_id, plan, alert_limit, status, cancel_at_period_end) values ${members.map((m) => `('s_${m}','${m}','plus',10,'active',false)`).join(",")};
      insert into watches (id, user_id, model, storages, colors, store_numbers, active, paused, created_at) values
        ${members.flatMap((m) => STORES.map((s) => `('w_${m}_${s}','${m}','duo','["512GB"]','["Star White"]','["${s}"]',true,false,'2026-11-05')`)).join(",")};
      insert into store_sku_status (store_number, part_number, status, quote, since, last_checked_at, pending_status) values
        ${STORES.map((s) => `('${s}','${PART}','unavailable','Currently unavailable',${iso(at(-300))},${iso(at(0))},null)`).join(",")};
      insert into push_subscriptions (id, user_id, endpoint, p256dh, auth, platform, standalone, created_at, last_sent_at, last_delivered_at) values
        -- two members whose phone takes the pushes and confirms them
        ('d_phone','phone','https://push.example/phone','k','a','ios',true,${iso(at(-30_000))},${iso(at(-60))},${iso(at(-60))}),
        ('d_both','both','https://push.example/both','k','a','ios',true,${iso(at(-30_000))},${iso(at(-60))},${iso(at(-60))});
    `);
  });
  beforeEach(() => { ops.length = 0; errors.length = 0; });
  const flag = async (id: string) => (await pg.query<{ email_with_push: boolean }>(`select email_with_push from users where id = '${id}'`)).rows[0]?.email_with_push;
  const changes = () => ops.filter((m) => m.startsWith("email alerts turned"));

  it("is off for every account until its member switches it on", async () => {
    for (const m of members) expect(await flag(m), m).toBe(false);
  });
  it("off: the phone gets the push and the inbox stays quiet; with no device the email is the alert", async () => {
    const r = await restock("R041", at(0));
    expect(r.pushed).toEqual(["both", "phone"]);
    expect(r.emailed).toEqual(["nodevice"]);
    expect(errors).toEqual([]);
  });
  it("turns on for that member only, and leaves a line when it changes", async () => {
    expect(await setEmailAlerts("both", true)).toBe(true);
    expect(await flag("both")).toBe(true);
    expect(await flag("phone")).toBe(false);
    expect(changes()).toEqual(["email alerts turned on by the member"]);
  });
  it("on: the next restock is pushed and emailed to that member, and to nobody else with a phone", async () => {
    const r = await restock("R055", at(5));
    expect(r.pushed).toEqual(["both", "phone"]);
    expect(r.emailed).toEqual(["both", "nodevice"]);
    // The copy is not a second notification row: the pushed alert already holds that rule × event.
    const rows = await pg.query<{ channel: string; n: number }>("select channel, count(*)::int n from notifications where user_id = 'both' group by 1 order by 1");
    expect(rows.rows).toEqual([{ channel: "push", n: 2 }]);
    expect(ops.some((m) => m.startsWith("alert email copy sent with push (1 alert(s))"))).toBe(true);
    expect(errors).toEqual([]);
  });
  it("turns off again, and the restock after that is push only", async () => {
    expect(await setEmailAlerts("both", false)).toBe(true);
    expect(await flag("both")).toBe(false);
    expect(changes()).toEqual(["email alerts turned off by the member"]);
    const r = await restock("R132", at(10));
    expect(r.pushed).toEqual(["both", "phone"]);
    expect(r.emailed).toEqual(["nodevice"]);
  });
  it("leaves no line when nothing changed, and says so when the account does not exist", async () => {
    expect(await setEmailAlerts("phone", false)).toBe(true);
    expect(await setEmailAlerts("nobody", true)).toBe(false);
    expect(changes()).toEqual([]);
  });
});

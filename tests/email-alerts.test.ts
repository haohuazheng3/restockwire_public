/**
 * The email part of the dashboard's "Alert delivery" row. Owner, 2026-12-29: email sits underneath every alert, on for
 * all members from day one, and no setting takes it away (switching push on least of all). So the row is a statement:
 * an On pill and the address. No switch, no route, no flag. Sending: tests/notify-email-too.test.ts.
 */
import { describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CDICTS } from "@/lib/i18n/cdict/all";

type Lang = keyof typeof CDICTS;
let lang: Lang = "en";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("@/components/i18n/LangProvider", () => ({ useT: () => CDICTS[lang], useLang: () => lang, useAppLocale: () => null }));

const { EmailAlerts } = await import("@/components/account/EmailAlerts");
const read = (p: string) => readFileSync(p, "utf8");
const html = (l: Lang = "en") => { lang = l; return renderToStaticMarkup(createElement(EmailAlerts, { email: "member@example.com" })); };

describe("the email part", () => {
  it("reads On and offers nothing to tap", () => {
    const out = html();
    expect(out).toContain('data-email-alerts="on"');
    expect(out).not.toContain('role="switch"');
    expect(out).not.toContain("<button");
    expect(out).toContain("gets every restock alert by email");
    expect(out).toContain("member@example.com");
  });
  it("is handed the address only: no device state can change what it shows", () => {
    const src = read("src/components/account/EmailAlerts.tsx");
    expect(src).toContain("export function EmailAlerts({ email }: { email: string })");
    expect(src).not.toMatch(/fetch\(|useState|useRouter|disabled/);
  });
  it("has its sentence in each language, naming the address once", () => {
    const en = CDICTS.en.account.channels;
    const langs = Object.keys(CDICTS) as Lang[];
    expect(langs.length).toBeGreaterThanOrEqual(12);
    for (const l of langs) {
      const d = CDICTS[l].account.channels;
      expect(Object.keys(d).sort(), l).toEqual(["always", "device", "email", "title"]);
      expect(d.always.match(/\{email\}/g)?.length, l).toBe(1);
      expect(d.always, l).not.toMatch(/\b(paused|won't|don't|not available|never|while|until)\b/i);
      if (!String(l).startsWith("en")) expect(d.always, l).not.toBe(en.always);
      const out = html(l);
      expect(out, l).toContain("member@example.com");
      expect(out, l).not.toContain("{email}");
    }
    lang = "en";
  });
  it("is not said the main site's way", () => {
    // docs/voice.md: the code is shared, the words are not.
    const en = Object.values(CDICTS.en.account.channels).join(" ");
    for (const theirs of ["Notifications & email", "Every restock alert is emailed to", "Every restock alert is also emailed to"]) expect(en).not.toContain(theirs);
  });
});

describe("what could have switched it off is gone", () => {
  const page = read("src/app/account/page.tsx");
  it("legacy alerts: no route, no flag read, On in the folded row", () => {
    expect(existsSync("src/app/api/me/email-alerts/route.ts")).toBe(false);
    expect(existsSync("src/lib/account/emailAlerts.ts")).toBe(false);
    expect(page).not.toMatch(/emailAlertState|emailWithPush/);
    expect(page).toContain("mailOn mail={<EmailAlerts email={u.email} />}");
  });
  it("Pokémon: the dashboard has no email switch, and the route only ever leaves email on", () => {
    const channels = read("src/app/account/pokemon/PokemonChannels.tsx");
    expect(channels).not.toMatch(/role="switch"|ChannelSwitch|enabled: !mail/);
    expect(read("src/app/api/pokemon/notifications/route.ts")).toContain("else await setPokemonEmail(user.id, true);");
    expect(read("src/app/api/pokemon/route.ts")).toContain("emailEnabled: input.emailEnabled || undefined,");
  });
  it("PS5: one switch left (push), and an email request only ever leaves email on", () => {
    const dash = read("src/components/ps5/Dashboard.tsx");
    expect(dash).not.toContain('aria-label="Email alerts"');
    expect(dash).not.toContain('channel: "email"');
    const route = read("src/app/api/ps5/route.ts");
    expect(route).toContain('} else if (cmd.action === "notify" && cmd.channel === "email") {');
    expect(route).toContain("update ps5_settings set email_on=true,updated_at=now() where user_id=${user.id} and not email_on");
  });
});

/**
 * The ways out added 2026-11-22 after members kept writing in to cancel: the note under "Turn off" (turning
 * notifications off is not ending the plan), the hint for an account that never paid (wrong address), and the
 * Refunds page's link to the cancel step.
 */
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@clerk/nextjs", () => ({ useClerk: () => ({ signOut: async () => undefined }) }));
vi.mock("@/components/ui/PendingLink", () => ({ PendingLink: (p: Record<string, unknown>) => createElement("a", p) }));
vi.mock("@/lib/track", () => ({ track: () => undefined }));

import { TurnOffNote } from "@/components/push/PushSetup";
import { OtherEmailHint } from "@/components/account/OtherEmailHint";
import { LangProvider } from "@/components/i18n/LangProvider";
import { CDICTS } from "@/lib/i18n/cdict/all";
import { nativeLocale } from "@/lib/i18n/locales";
import Refunds from "@/app/refunds/page";

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
const RENEWING = { plan: "Plus", renewsAt: "2026-12-09T13:56:33Z" };

describe("cancel shortcuts", () => {
  it("after Turn off: the plan still renews, and the way to end it", () => {
    const html = renderToStaticMarkup(createElement(TurnOffNote, { renewing: RENEWING }));
    expect(text(html)).toContain("Notifications are off on this device, but Plus still renews on Dec 9. Turning notifications off does not end the subscription.");
    expect(html).toContain('href="/account/cancel"');
    expect(text(html)).toContain("End subscription");
  });
  it("speaks the member's language (French)", () => {
    const fr = nativeLocale("fr-fr")!;
    const note = createElement(TurnOffNote, { renewing: RENEWING });
    // LangProvider's props require children, so they are built first: an inline `children` fails react/no-children-prop.
    const props = { loc: fr, app: fr, d: CDICTS.fr, children: note };
    const html = renderToStaticMarkup(createElement(LangProvider, props));
    expect(text(html)).toContain("ne met pas fin à l’abonnement");
    expect(text(html)).toContain("Mettre fin à l’abonnement");
  });
  it("an account that never paid: which address it is, and a sign-out to switch", () => {
    const html = renderToStaticMarkup(createElement(OtherEmailHint, { email: "new@example.com" }));
    expect(text(html)).toContain("Signed in as new@example.com: this account has no plan. Paid with another address?");
    expect(text(html)).toContain("Sign out");
  });
  it("Refunds links to the cancel step and says turning notifications off is not ending", () => {
    const html = renderToStaticMarkup(createElement(Refunds));
    expect(html).toContain('href="/account/cancel"');
    expect(text(html)).toContain("Turning notifications off does not end the plan.");
  });
  it("every language has the three new lines with their placeholders", () => {
    for (const [lang, d] of Object.entries(CDICTS)) {
      const p = d.alerts.plan;
      expect(p.turnOffNote, lang).toMatch(/\{plan\}[\s\S]*\{date\}|\{date\}[\s\S]*\{plan\}/);
      expect(p.contactCancel, lang).toContain("{plan}");
      expect(p.contactCancel, lang).toContain("{date}");
      expect(p.otherEmail, lang).toContain("{email}");
    }
  });
});

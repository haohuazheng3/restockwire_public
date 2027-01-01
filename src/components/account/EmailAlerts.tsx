"use client";
/**
 * The lower half of the dashboard's "Alert delivery" row. Owner, 2026-12-29: email sits underneath every alert. It is
 * on for all members from day one and no setting takes it away, so this is a statement and not a control: an On pill
 * and the address the alerts go to. (From 2026-12-02 it was a switch, and it flipped to Off by itself the moment a
 * phone took push; members read that as push having cancelled their email.) The sending rule: stock/notify.ts.
 */
import { useT } from "@/components/i18n/LangProvider";
import { B } from "@/components/push/PushSetup";
import { MailIcon } from "./icons";

export function EmailAlerts({ email }: { email: string }) {
  const t = useT().account;
  const d = t.channels;
  return (
    <div data-email-alerts="on">
      <h3 className="flex min-w-0 flex-wrap items-center gap-2 text-base font-semibold">
        <span aria-hidden className="text-ink-2"><MailIcon /></span>
        {d.email}
        <span className="rounded-full bg-ok/15 px-2.5 py-0.5 text-xs font-semibold text-ok">{t.push.pill.on}</span>
      </h3>
      <p className="mt-1.5 max-w-xl text-sm text-ink-2"><B text={d.always} vars={{ email: <bdi className="break-words font-medium text-ink">{email}</bdi> }} /></p>
    </div>
  );
}

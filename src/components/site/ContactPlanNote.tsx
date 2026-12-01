"use client";
/**
 * Above the contact form, for a signed-in reader (owner 2026-11-22): a paying member gets the way out without
 * writing in ("End subscription" → /account/cancel, the plan's cancel step on the dashboard), a cancelled one sees
 * that it already is and until when, and an account that never paid is told it may be the wrong address. Members
 * looked for cancelling on the dashboard, then opened Contact and wrote in. Signed out: nothing.
 */
import { useEffect, useState } from "react";
import { useAuth, useUser } from "@clerk/nextjs";
import { fetchMe, type Me } from "@/lib/me";
import { PLANS, isPaidPlan } from "@/lib/plans";
import { useLang, useT } from "@/components/i18n/LangProvider";
import { Rich } from "@/components/i18n/Rich";
import { day, fill } from "@/lib/i18n/format";
import { track } from "@/lib/track";
import { OtherEmailHint } from "@/components/account/OtherEmailHint";

export function ContactPlanNote() {
  const { isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();
  const d = useT().alerts.plan;
  const lang = useLang();
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    let gone = false;
    void fetchMe().then((m) => { if (!gone) setMe(m); });
    return () => { gone = true; };
  }, [isLoaded, isSignedIn]);
  if (!isSignedIn || !me?.signedIn || !me.plan) return null;
  const box = "pane-2 my-5 p-4 text-sm text-ink";
  const { key, cancelAtPeriodEnd, endsAt } = me.plan;
  if (isPaidPlan(key)) {
    const plan = PLANS[key].name;
    const date = endsAt ? day(lang, endsAt, "UTC") : "";
    if (cancelAtPeriodEnd) return <div className={box}><Rich text={fill(d.cancelled, { plan })} vars={{ date: <b>{date}</b> }} /></div>;
    return (
      <div className={box}>
        <div>{fill(d.contactCancel, { plan, date })}</div>
        {/* .prose-site colours every link: the destructive label keeps its own colour and no underline. */}
        <a href="/account/cancel" className="btn btn-ghost btn-sm mt-3" style={{ color: "var(--bad)", textDecoration: "none" }} onClick={() => track("cancel_shortcut", { from: "contact", plan: key })}>{d.cancelSub}</a>
      </div>
    );
  }
  const email = user?.primaryEmailAddress?.emailAddress;
  if (me.everPaid || !email) return null;
  return <div className={box}><OtherEmailHint email={email} className="" /></div>;
}

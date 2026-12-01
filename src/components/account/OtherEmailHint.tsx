"use client";
/**
 * For an account that has never paid: which address this is, and a sign-out to switch to the one that paid. A
 * member signed in with another address lands on a fresh, empty account with no plan and no "End subscription",
 * and writes in instead (owner 2026-11-22). Dashboard Plan row and contact page.
 */
import { useClerk } from "@clerk/nextjs";
import { useAppLocale, useT } from "@/components/i18n/LangProvider";
import { fill } from "@/lib/i18n/format";
import { signInHome } from "@/lib/i18n/locales";

export function OtherEmailHint({ email, className = "text-sm text-ink-2" }: { email: string; className?: string }) {
  const { signOut } = useClerk();
  const t = useT();
  const home = signInHome(useAppLocale() ?? undefined);
  return (
    <div className={className}>
      {fill(t.alerts.plan.otherEmail, { email })}{" "}
      <button type="button" className="font-medium text-accent hover:underline" onClick={() => void signOut({ redirectUrl: `${home}?signin=1&next=${encodeURIComponent("/account")}` })}>{t.account.signOut}</button>
    </div>
  );
}

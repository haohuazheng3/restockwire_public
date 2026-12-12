"use client";
/**
 * Email + 6-digit code, in place (Clerk's future API, our own UI): an unknown email becomes a sign-up.
 * Calls onSignedIn once the session is active.
 *
 * A code that was sent before the page went away is picked up again (lib/signInResume.ts): the code field comes back
 * for the same address, and Clerk still holds the attempt, so the code already in the inbox works.
 */
import { useEffect, useRef, useState } from "react";
import { useAuth, useSignIn, useSignUp } from "@clerk/nextjs";
import { track } from "@/lib/track";
import { useLang, useT } from "@/components/i18n/LangProvider";
import { Rich } from "@/components/i18n/Rich";
import { fill } from "@/lib/i18n/format";
import { clearPendingSignIn, readPendingSignIn, savePendingSignIn, type PendingSignIn } from "@/lib/signInResume";
import { lastAlertHref } from "@/lib/alertLightbox";
import { clerkCode, clerkMessage, isAlreadyVerified, isUnknownAddress } from "@/lib/clerkError";
import { passProtectChecks, type ProtectGated } from "@/lib/protectCheck";

/**
 * Codes this page has requested, per address: each new one cancels the one before. It lives outside the component
 * because stepping back in the alert setup mounts the form again. A reader whose mail runs a minute late keeps
 * asking, and keeps typing the code the newest request just cancelled.
 */
const SENT = new Map<string, number>();

export function EmailSignIn({ onSignedIn, onVerifying, cta, carry }: {
  onSignedIn: () => Promise<void> | void;
  /** Called just before the session starts (the page should not react to "signed in" on its own then). */
  onVerifying?: () => void; cta?: string;
  /** What else to keep with a sign-in that is waiting for its code (the alert setup's ticks), should the page reload meanwhile. */
  carry?: () => Pick<PendingSignIn, "set">;
}) {
  const d = useT().alerts.signIn;
  const lang = useLang();
  const { isLoaded } = useAuth();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<"signin" | "signup" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Codes requested for the address on screen; from the second on, the form names the one that counts. */
  const [sent, setSent] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (mode) codeRef.current?.focus(); }, [mode]);

  // A code was sent and the page went away (the mail app came to the front, the browser dropped the page): back on
  // the code field for the same address, as long as Clerk still holds that attempt. Otherwise the address is filled
  // in, one tap from a new code.
  const resumed = useRef(false);
  useEffect(() => {
    if (!isLoaded || !signIn || !signUp || resumed.current) return;
    resumed.current = true;
    const p = readPendingSignIn();
    if (!p) return;
    const alive = p.mode === "signin"
      ? signIn.status === "needs_first_factor" && (signIn.identifier ?? "").toLowerCase() === p.email
      : (signUp.emailAddress ?? "").toLowerCase() === p.email && signUp.unverifiedFields.includes("email_address");
    // After this render, never inside the effect: the fields are this component's own state.
    window.setTimeout(() => {
      setEmail(p.email);
      if (alive) { setMode(p.mode); setSent(Math.max(1, SENT.get(p.email) ?? 0)); track("signin_resumed", { mode: p.mode }); }
    }, 0);
  }, [isLoaded, signIn, signUp]);

  // Clerk Protect can hold an attempt until the browser runs a challenge (lib/protectCheck.ts): run it after each step.
  const protectRef = useRef<HTMLDivElement>(null);
  const [protectVisible, setProtectVisible] = useState(false);
  const gate = (res: unknown) => passProtectChecks(res as ProtectGated, protectRef.current, { setWidgetVisible: setProtectVisible });

  const sendCode = async () => {
    if (!signIn || !signUp) return;
    const addr = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) { setError(d.invalidEmail); return; }
    setBusy(true); setError(null);
    try {
      const created = await signIn.create({ identifier: addr });
      if (!created.error) {
        await gate(signIn);
        const sent = await signIn.emailCode.sendCode();
        if (sent.error) throw sent.error;
        setMode("signin");
        savePendingSignIn({ email: addr, mode: "signin", href: lastAlertHref() ?? undefined, ...carry?.() });
      } else if (isUnknownAddress(created.error)) {
        const su = await signUp.create({ emailAddress: addr });
        if (su.error) throw su.error;
        await gate(signUp);
        const sent = await signUp.verifications.sendEmailCode();
        if (sent.error) throw sent.error;
        setMode("signup");
        savePendingSignIn({ email: addr, mode: "signup", href: lastAlertHref() ?? undefined, ...carry?.() });
      } else {
        throw created.error;
      }
      const n = (SENT.get(addr) ?? 0) + 1;
      SENT.set(addr, n);
      setSent(n);
      track("code_sent", { n });
    } catch (e) {
      track("signin_error", { stage: "send", code: clerkCode(e) ?? "other" });
      setError(clerkMessage(e, d.clerk, lang === "en", d.failed));
    }
    finally { setBusy(false); }
  };

  const verify = async () => {
    if (!signIn || !signUp) return;
    const c = code.replace(/\D/g, "");
    if (c.length < 6) { setError(d.enterCode); return; }
    setBusy(true); setError(null);
    onVerifying?.();
    try {
      if (mode === "signin") {
        const r = await signIn.emailCode.verifyCode({ code: c });
        // A code already used means the attempt is past it: read its status instead of failing on every press.
        if (r.error && !isAlreadyVerified(r.error)) throw r.error;
        await gate(signIn);
        if (signIn.status !== "complete") throw new Error(fill(d.incomplete, { status: `${signIn.status}` }));
        const f = await signIn.finalize();
        if (f.error) throw f.error;
      } else {
        const r = await signUp.verifications.verifyEmailCode({ code: c });
        if (r.error && !isAlreadyVerified(r.error)) throw r.error;
        await gate(signUp);
        if (signUp.status !== "complete") throw new Error(fill(d.incomplete, { status: `${signUp.status}` }));
        const f = await signUp.finalize();
        if (f.error) throw f.error;
      }
      track("signed_in", { mode });
      SENT.delete(email.trim().toLowerCase());
      clearPendingSignIn();
      await onSignedIn();
    } catch (e) {
      // The error and the number of codes behind it: otherwise a sign-in that never finishes reads the same
      // whether the code was wrong, stale, or one request too many.
      // Plus the attempt's status and what Clerk still asks for: a verified sign-up that never completes says why.
      track("signin_error", { stage: "verify", code: clerkCode(e) ?? "other", mode, sent,
        status: `${mode === "signin" ? signIn.status : signUp.status}`, missing: mode === "signup" ? signUp.missingFields.join(",") : "" });
      setError(clerkMessage(e, d.clerk, lang === "en", d.failed));
    }
    finally { setBusy(false); }
  };

  return (
    <div>
      {!mode ? (
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void sendCode(); }}>
          <input className="input" type="email" inputMode="email" autoComplete="email" placeholder={d.placeholder} value={email} onChange={(e) => setEmail(e.target.value)} required disabled={busy} aria-label={d.emailLabel} />
          <button className="btn btn-primary sm:w-52" type="submit" disabled={busy || !isLoaded} aria-busy={busy}>{busy ? <><span className="spinner" />{` ${d.sending}`}</> : cta ?? d.sendCode}</button>
        </form>
      ) : (
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); void verify(); }}>
          <input ref={codeRef} className="input input-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} placeholder="••••••" value={code} aria-label={d.codeLabel}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} disabled={busy} />
          <button className="btn btn-primary sm:w-52" type="submit" disabled={busy || code.length < 6} aria-busy={busy}>{busy ? <><span className="spinner" />{` ${d.verifying}`}</> : d.verify}</button>
        </form>
      )}
      <div id="clerk-captcha" className="mt-2" />
      <div ref={protectRef} className="mt-2" hidden={!protectVisible} />
      {mode && (
        <p className="mt-2 text-xs text-ink-3">
          <Rich text={d.codeSent} vars={{ email: <span className="text-ink-2">{email}</span> }} /> ·{" "}
          <button type="button" className="underline-offset-2 hover:underline" disabled={busy} onClick={() => { setCode(""); void sendCode(); }}>{d.resend}</button> ·{" "}
          <button type="button" className="underline-offset-2 hover:underline" disabled={busy} onClick={() => { clearPendingSignIn(); setMode(null); setCode(""); setError(null); }}>{d.changeEmail}</button>
        </p>
      )}
      {mode && sent > 1 && <p className="mt-1 text-xs font-medium text-warn">{d.newestCode}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-bad">{error}</p>}
      {!mode && <p className="mt-2 text-xs text-ink-3"><Rich text={d.terms} vars={{ terms: <a className="underline" href="/terms">{d.termsLink}</a>, privacy: <a className="underline" href="/privacy">{d.privacyLink}</a> }} /></p>}
    </div>
  );
}

"use client";
/**
 * Email + 6-digit code, in place (Clerk's future API, our own UI): an unknown email becomes a sign-up.
 * Calls onSignedIn once the session is active.
 *
 * A code that was sent before the page went away is picked up again (lib/signInResume.ts): the code field comes back
 * for the same address, and Clerk still holds the attempt, so the code already in the inbox works.
 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useAuth, useSignIn, useSignUp } from "@clerk/nextjs";
import { track } from "@/lib/track";
import { useLang, useT } from "@/components/i18n/LangProvider";
import { Rich } from "@/components/i18n/Rich";
import { fill } from "@/lib/i18n/format";
import { clearPendingSignIn, readPendingSignIn, savePendingSignIn, type PendingSignIn } from "@/lib/signInResume";
import { pendingPokemonSetup } from "@/lib/pokemon/checkoutRequest";
import { clearSignInRetry, rememberSignInRetry } from "@/lib/signInRetry";
import { useEmailViewport } from "./useEmailViewport";
import { lastAlertHref } from "@/lib/alertLightbox";
import { blockKind, clerkCode, clerkMessage, isAlreadyVerified, isBlocked, isUnknownAddress } from "@/lib/clerkError";
import { passProtectChecks, type ProtectGated } from "@/lib/protectCheck";

/**
 * Codes this page has requested, per address: each new one cancels the one before. It lives outside the component
 * because stepping back in the alert setup mounts the form again. A reader whose mail runs a minute late keeps
 * asking, and keeps typing the code the newest request just cancelled.
 */
const SENT = new Map<string, number>();

/** The pause before the one automatic second try of a refused Send code (see isBlocked). */
const BLOCK_RETRY_MS = 3000;

export function EmailSignIn({ onSignedIn, onVerifying, cta, carry, compact, alternatives, pokemon, ps5, gpu, gold, onAttempt }: {
  onAttempt?: () => void;
  compact?: boolean;
  alternatives?: ReactNode;
  pokemon?: boolean;
  ps5?: boolean;
  /** The graphics card setup: the same form as the PS5 one, its events named gpu_*. */
  gpu?: boolean;
  /** The gold setup: the same form again, its events named gold_*. */
  gold?: boolean;
  onSignedIn: () => Promise<void> | void;
  /** Called just before the session starts (the page should not react to "signed in" on its own then). */
  onVerifying?: () => void; cta?: string;
  /** What else to keep with a sign-in that is waiting for its code (the alert setup's ticks), should the page reload meanwhile. */
  carry?: () => Pick<PendingSignIn, "set" | "href">;
}) {
  const t = useT();
  const d = t.alerts.signIn;
  const lang = useLang();
  const { isLoaded } = useAuth();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const ready = !!(isLoaded && signIn && signUp);
  const [timedOut, setTimedOut] = useState(false);
  const [offline, setOffline] = useState(false);
  const loadFailed = !ready && (timedOut || offline);
  const requested = useRef(false);
  const started = useRef(false);
  const setup = !!onAttempt;
  const expected = setup ? carry?.().href : undefined;
  const seenEmail = useRef(false);
  useEffect(() => {
    if (setup && !seenEmail.current) {
      seenEmail.current = true;
      track(gold ? "gold_email_viewed" : gpu ? "gpu_email_viewed" : ps5 ? "ps5_email_viewed" : "pokemon_email_viewed");
    }
  }, [setup, ps5, gpu, gold]);
  const seenReady = useRef(false);
  useEffect(() => {
    if (ready) {
      clearSignInRetry();
      if (setup && !seenReady.current) {
        seenReady.current = true;
        track(gold ? "gold_email_ready" : gpu ? "gpu_email_ready" : ps5 ? "ps5_email_ready" : "pokemon_email_ready");
      }
      return;
    }
    const update = () => setOffline(!navigator.onLine);
    const check = window.setTimeout(update, 0);
    const timer = window.setTimeout(() => {
      setTimedOut(true);
      track("signin_load_failed", { offline: !navigator.onLine, setup });
    }, 8000);
    window.addEventListener("offline", update);
    window.addEventListener("online", update);
    return () => {
      window.clearTimeout(check);
      window.clearTimeout(timer);
      window.removeEventListener("offline", update);
      window.removeEventListener("online", update);
    };
  }, [ready, setup, ps5, gpu, gold]);

  function retryLoad() {
    if (ready || requested.current) return;
    if (!navigator.onLine) { setTimedOut(true); setOffline(true); return; }
    requested.current = true;
    track("signin_load_retry", { setup });
    if (!setup) rememberSignInRetry(lastAlertHref(), carry?.().set);
    else onAttempt?.();
    window.location.reload();
  }

  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<"signin" | "signup" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Codes requested for the address on screen; from the second on, the form names the one that counts. */
  const [sent, setSent] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);
  const formRoot = useEmailViewport(!!mode, loadFailed, error);
  const editEmail = useRef(false);
  useEffect(() => {
    if (mode || !editEmail.current) return;
    editEmail.current = false;
    const field = formRoot.current?.querySelector<HTMLInputElement>("input[type=email]");
    field?.focus();
    field?.select();
  }, [mode, formRoot]);
  useEffect(() => { if (mode) codeRef.current?.focus(); }, [mode]);

  // A code was sent and the page went away (the mail app came to the front, the browser dropped the page): back on
  // the code field for the same address, as long as Clerk still holds that attempt. Otherwise the address is filled
  // in, one tap from a new code.
  const resumed = useRef(false);
  useEffect(() => {
    if (!isLoaded || !signIn || !signUp || resumed.current) return;
    resumed.current = true;
    const p = readPendingSignIn();
    if (!p || (expected ? expected !== p.href : pendingPokemonSetup(p.href) || p.href === "/ps5?setup=resume" || p.href === "/gpu?setup=resume" || p.href === "/gold?setup=resume")) return;
    const alive = p.mode === "signin"
      ? signIn.status === "needs_first_factor" && (signIn.identifier ?? "").toLowerCase() === p.email
      : (signUp.emailAddress ?? "").toLowerCase() === p.email && signUp.unverifiedFields.includes("email_address");
    // After this render, never inside the effect: the fields are this component's own state.
    window.setTimeout(() => {
      setEmail(current => current || p.email);
      if (alive) { setMode(p.mode); setSent(Math.max(1, SENT.get(p.email) ?? 0)); track("signin_resumed", { mode: p.mode }); }
    }, 0);
  }, [isLoaded, signIn, signUp, expected]);

  // Clerk Protect can hold an attempt until the browser runs a challenge (lib/protectCheck.ts): run it after each step.
  const protectRef = useRef<HTMLDivElement>(null);
  const [protectVisible, setProtectVisible] = useState(false);
  const gate = (res: unknown) => passProtectChecks(res as ProtectGated, protectRef.current, { setWidgetVisible: setProtectVisible });

  const sendCode = async (again = false) => {
    if (!ready || busy || !signIn || !signUp) return;
    let blocked = false;
    const addr = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) { setError(d.invalidEmail); return; }
    setBusy(true); setError(null);
    if (pokemon || ps5 || gpu || gold) track(gold ? "gold_code_requested" : gpu ? "gpu_code_requested" : ps5 ? "ps5_code_requested" : "pokemon_code_requested");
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
      if (pokemon || ps5 || gpu || gold) track(gold ? "gold_code_sent" : gpu ? "gpu_code_sent" : ps5 ? "ps5_code_sent" : "pokemon_code_sent", { resend: n > 1 });
      onAttempt?.();
    } catch (e) {
      track("signin_error", { stage: "send", code: clerkCode(e) ?? "other" });
      // Refused by one of Clerk's protections (lib/clerkError.ts): one more try after a pause, then our sentence.
      blocked = isBlocked(e) && !again;
      if (isBlocked(e)) track("signin_blocked", { again, kind: blockKind(e) ?? "" });
      if (!blocked) setError(clerkMessage(e, d.clerk, lang === "en", d.failed));
    }
    finally { if (!blocked) setBusy(false); }
    if (!blocked) return;
    await new Promise((resolve) => window.setTimeout(resolve, BLOCK_RETRY_MS));
    // The form is gone (the sheet was closed during the pause): no code is sent behind the visitor's back.
    if (formRoot.current) await sendCode(true);
    else setBusy(false);
  };

  /** The full code last sent off without a tap: each one goes once. */
  const tried = useRef("");
  const verify = async (typed?: string) => {
    if (!ready || busy || !signIn || !signUp) return;
    const c = (typed ?? code).replace(/\D/g, "");
    if (c.length < 6) { setError(d.enterCode); return; }
    setBusy(true); setError(null);
    if (setup) track(gold ? "gold_verify_requested" : gpu ? "gpu_verify_requested" : ps5 ? "ps5_verify_requested" : "pokemon_verify_requested");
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
      if (pokemon || ps5 || gpu || gold) {
        track(gold ? "gold_auth_complete" : gpu ? "gpu_auth_complete" : ps5 ? "ps5_auth_complete" : "pokemon_auth_complete", { mode, method: "email" });
      }
      SENT.delete(email.trim().toLowerCase());
      clearSignInRetry();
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
    <div ref={formRoot} data-private="true" data-email-sign-in="">
      {loadFailed && (
        <div role="alert" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-line px-3 py-2 text-sm">
          <span className="min-w-32 flex-1">{d.loadFailed}</span>
          <button type="button" className="btn btn-ghost btn-sm min-h-10" onClick={retryLoad} disabled={offline}>{t.chrome.error.retry}</button>
        </div>
      )}
      {!mode && alternatives}
      {!mode ? (
        <form className={compact ? "grid gap-3" : "flex flex-col gap-2 sm:flex-row"} onSubmit={(e) => {
          e.preventDefault();
          if (setup && ready && !busy) track(gold ? "gold_email_submitted" : gpu ? "gpu_email_submitted" : ps5 ? "ps5_email_submitted" : "pokemon_email_submitted");
          void sendCode();
        }}>
          <label className={compact ? "relative block" : "contents"}>
            {compact && <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
              className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-ink-2">
              <rect x="2" y="4" width="20" height="16" rx="4" /><path d="m3 6 8 6a1.7 1.7 0 0 0 2 0l8-6" />
            </svg>}
            <input className={compact ? "input h-13 !rounded-2xl !ps-12" : "input"} type="email" inputMode="email" autoComplete="email" placeholder={d.placeholder} value={email} onChange={(e) => {
              setError(null);
              setEmail(e.target.value);
              if (setup && e.target.value && !started.current) {
                started.current = true;
                track(gold ? "gold_email_started" : gpu ? "gpu_email_started" : ps5 ? "ps5_email_started" : "pokemon_email_started");
              }
            }} required disabled={busy} aria-label={d.emailLabel} />
          </label>
          <button className={compact ? "btn btn-primary min-h-12 !rounded-2xl w-full" : "btn btn-primary sm:w-52"} type="submit" disabled={busy || !ready} hidden={loadFailed} aria-busy={busy}>{busy ? <><span className="spinner" />{` ${d.sending}`}</> : cta ?? d.sendCode}</button>
        </form>
      ) : (
        <form className={compact ? "grid gap-3" : "flex flex-col gap-2 sm:flex-row"} onSubmit={(e) => { e.preventDefault(); void verify(); }}>
          {compact && <p className="break-words text-sm text-ink-2" role="status">
            <Rich text={d.codeSent} vars={{ email: <span className="font-medium text-ink">{email}</span> }} />
          </p>}
          <input ref={codeRef} className={compact ? "input input-code h-14 !rounded-2xl" : "input input-code"} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} placeholder="••••••" value={code} aria-label={d.codeLabel}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, "").slice(0, 6);
              setError(null); setCode(next);
              // Six digits are the whole answer, so they go off without a tap on Verify (owner, 2026-12-29); the button
              // stays for a second try.
              if (next.length < 6) tried.current = "";
              else if (next !== tried.current) { tried.current = next; void verify(next); }
            }} disabled={busy} />
          <button className={compact ? "btn btn-primary min-h-12 !rounded-2xl w-full" : "btn btn-primary sm:w-52"} type="submit" disabled={busy || !ready || code.length < 6} hidden={loadFailed} aria-busy={busy}>{busy ? <><span className="spinner" />{` ${d.verifying}`}</> : d.verify}</button>
        </form>
      )}
      {error && <p role="alert" data-entry-error="" className="mt-2 text-sm leading-5 text-bad">{error}</p>}
      <div id="clerk-captcha" className="mt-2" />
      <div ref={protectRef} className="mt-2" hidden={!protectVisible} />
      {mode && (
        <p className="mt-2 text-xs text-ink-3">
          {!compact && <><Rich text={d.codeSent} vars={{ email: <span className="text-ink-2">{email}</span> }} /> ·{" "}</>}
          <button type="button" className="py-1 text-accent underline-offset-2 hover:underline" disabled={busy || !ready} onClick={() => { setCode(""); void sendCode(); }}>{d.resend}</button> ·{" "}
          <button type="button" className="py-1 text-accent underline-offset-2 hover:underline" disabled={busy} onClick={() => { clearPendingSignIn(); setMode(null); setCode(""); setError(null); editEmail.current = true; }}>{d.changeEmail}</button>
        </p>
      )}
      {mode && sent > 1 && <p className="mt-1 text-xs font-medium text-warn">{d.newestCode}</p>}
      {!mode && <p className={compact ? "mt-3 text-center text-xs leading-5 text-ink-2" : "mt-2 text-xs text-ink-3"}><Rich text={d.terms} vars={{ terms: <a className="underline" target={compact ? "_blank" : undefined} rel="noopener" href="/terms">{d.termsLink}</a>, privacy: <a className="underline" target={compact ? "_blank" : undefined} rel="noopener" href="/privacy">{d.privacyLink}</a> }} /></p>}
    </div>
  );
}

/**
 * Reading a Clerk error: which cause, and which sentence.
 *
 * The cause sits in `errors[0]` ("form_code_incorrect" and its wording). The top-level `code` of an API error is the
 * same word for all of them, "api_response_error" (@clerk/shared 4.43), so it is the last thing to look at. Reading
 * it first (until 2026-12-05) had two effects: the signin_error event could not tell a wrong code from an expired
 * one, and a reader on a page in another language got Clerk's English sentence, since our own sentences
 * (cdict, alerts.signIn.clerk) are keyed by the cause.
 */
export interface ClerkErrorLike {
  code?: string; longMessage?: string; message?: string;
  errors?: { code?: string; longMessage?: string; message?: string }[];
}

/** The cause as Clerk names it ("verification_expired"), if it named one. */
export function clerkCode(e: unknown): string | undefined {
  const err = e as ClerkErrorLike | null | undefined;
  return err?.errors?.[0]?.code || err?.code || undefined;
}

/** Clerk's English sentence for it; the longer wording wins. */
export function clerkSentence(e: unknown): string | undefined {
  const err = e as ClerkErrorLike | null | undefined;
  const first = err?.errors?.[0];
  return first?.longMessage || first?.message || err?.longMessage || err?.message || undefined;
}

/**
 * "action_blocked": one of Clerk's sign-up protections refused the attempt. FlowGlance 2027-01-02: three iPhone
 * visitors from ChatGPT got it on their first Send code. The one who pressed again five seconds later received the
 * code; the other two left with Clerk's sentence, which names nothing to do. The form tries once more by itself
 * (EmailSignIn), then shows our sentence, in English too.
 */
export function isBlocked(e: unknown): boolean {
  return clerkCode(e) === "action_blocked";
}
/** Which protection, as Clerk labels it in the error's `meta.kind`, for the signin_blocked event. Never shown. */
export function blockKind(e: unknown): string | undefined {
  const meta = (e as { errors?: { meta?: { kind?: unknown } }[] } | null | undefined)?.errors?.[0]?.meta;
  return typeof meta?.kind === "string" ? meta.kind.slice(0, 40) : undefined;
}
/** Causes where our sentence is shown in English as well: Clerk's own names nothing the visitor can do. */
export const OUR_WORDING: ReadonlySet<string> = new Set(["action_blocked"]);

/** The line under the form. Not English and the cause is in `table`: our sentence. Else Clerk's. Else `fallback`. */
export function clerkMessage(e: unknown, table: Record<string, string>, english: boolean, fallback: string): string {
  const code = clerkCode(e);
  if ((!english || (code && OUR_WORDING.has(code))) && code && Object.hasOwn(table, code)) return table[code];
  return clerkSentence(e) || (code && Object.hasOwn(table, code) ? table[code] : fallback);
}

/** True when Clerk has no account for the address, which sends the form to sign-up. Without a code, the wording decides. */
export function isUnknownAddress(e: unknown): boolean {
  const err = e as ClerkErrorLike | null | undefined;
  if (clerkCode(e) === "form_identifier_not_found") return true;
  return /not found|couldn't find|no account/i.test([clerkSentence(e), err?.longMessage, err?.message].filter(Boolean).join(" "));
}

/**
 * "verification_already_verified": the code went through on an earlier press. Repeating the answer helps nobody, so
 * the form moves on to the attempt's status (PickupChecker FlowGlance 2026-12-08: a sign-up stuck on this answer until
 * Clerk said too_many_requests, and the visitor left with no account; same form here).
 */
export function isAlreadyVerified(e: unknown): boolean {
  return clerkCode(e) === "verification_already_verified";
}

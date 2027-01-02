/**
 * Sign-in errors are read by their cause (2026-12-05).
 *
 * An API error from Clerk says "api_response_error" at the top and the real cause in errors[0]. The form looked at
 * the top first: every signin_error event carried the same word, and no page outside English ever showed its own
 * sentence. The errors here are made with Clerk's class, so a new shape in a later release fails a test first.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ClerkAPIResponseError } from "@clerk/shared/error";
import { CDICTS } from "@/lib/i18n/cdict/all";
import {
  OUR_WORDING, blockKind, clerkCode, clerkMessage, clerkSentence, isAlreadyVerified, isBlocked, isUnknownAddress,
} from "@/lib/clerkError";

const fromClerk = (code: string, message: string, long?: string) =>
  new ClerkAPIResponseError(message, { data: [{ code, message, long_message: long ?? message }], status: 422 });

describe("reading a Clerk error", () => {
  it("takes the cause from errors[0]", () => {
    const e = fromClerk("verification_expired", "Expired", "This code has expired.");
    expect((e as { code?: string }).code).toBe("api_response_error");
    expect(clerkCode(e)).toBe("verification_expired");
    expect(clerkSentence(e)).toBe("This code has expired.");
  });

  it("uses the top level only when errors[0] is missing", () => {
    expect(clerkCode({ code: "network_error", message: "offline" })).toBe("network_error");
    expect(clerkCode(new Error("Load failed"))).toBeUndefined();
    expect(clerkSentence(new Error("Load failed"))).toBe("Load failed");
    expect(clerkCode(null)).toBeUndefined();
    expect(clerkSentence(undefined)).toBeUndefined();
  });

  it("gives each language its own sentence for each cause it lists", () => {
    const causes = Object.keys(CDICTS.en.alerts.signIn.clerk);
    expect(causes.length).toBeGreaterThan(0);
    for (const [lang, dict] of Object.entries(CDICTS)) {
      const d = dict.alerts.signIn;
      for (const code of causes) {
        const line = clerkMessage(fromClerk(code, "as Clerk put it"), d.clerk, lang === "en", d.failed);
        expect(line, `${lang} ${code}`).toBe(lang === "en" && !OUR_WORDING.has(code) ? "as Clerk put it" : d.clerk[code]);
      }
    }
  });

  it("answers a refused attempt with our own sentence in every language, and tries once more first", () => {
    const refused = { errors: [{ code: "action_blocked", message: "Unable to complete action", meta: { kind: "device_check" } }] };
    expect(isBlocked(refused)).toBe(true);
    expect(isBlocked(fromClerk("form_code_incorrect", "x"))).toBe(false);
    expect(blockKind(refused)).toBe("device_check");
    expect(blockKind(fromClerk("action_blocked", "x"))).toBeUndefined();
    for (const [lang, dict] of Object.entries(CDICTS)) {
      const d = dict.alerts.signIn;
      expect(d.clerk.action_blocked, lang).toBeTruthy();
      expect(clerkMessage(refused, d.clerk, lang === "en", d.failed), lang).toBe(d.clerk.action_blocked);
    }
    // The form: one automatic second try after a pause, only while it is still on the page, and the cause is logged.
    const form = readFileSync("src/components/alerts/EmailSignIn.tsx", "utf8");
    expect(form).toContain("blocked = isBlocked(e) && !again;");
    expect(form).toContain("if (formRoot.current) await sendCode(true);");
    expect(form).toContain('track("signin_blocked", { again, kind: blockKind(e) ?? "" });');
  });

  it("keeps Clerk's sentence for an unlisted cause and ours when Clerk said nothing", () => {
    const d = CDICTS.de.alerts.signIn;
    expect(clerkMessage(fromClerk("brand_new_cause", "short", "The long wording."), d.clerk, false, d.failed)).toBe("The long wording.");
    expect(clerkMessage({}, d.clerk, false, d.failed)).toBe(d.failed);
    const en = CDICTS.en.alerts.signIn;
    expect(clerkMessage({ code: "form_code_incorrect" }, en.clerk, true, en.failed)).toBe(en.clerk.form_code_incorrect);
    expect(clerkMessage(fromClerk("toString", "x"), d.clerk, false, d.failed)).toBe("x"); // inherited keys are not sentences
  });

  it("knows an address without an account by the cause, and by the wording when no cause came", () => {
    expect(isUnknownAddress(fromClerk("form_identifier_not_found", "Kein Konto"))).toBe(true);
    expect(isUnknownAddress({ message: "Couldn't find your account." })).toBe(true);
    expect(isUnknownAddress(fromClerk("form_code_incorrect", "Incorrect code"))).toBe(false);
    expect(isUnknownAddress(undefined)).toBe(false);
  });
});

describe("EmailSignIn", () => {
  const src = readFileSync("src/components/alerts/EmailSignIn.tsx", "utf8");

  it("has no reader of its own for Clerk's errors", () => {
    expect(src).toContain('from "@/lib/clerkError"');
    expect(src).not.toMatch(/\.error\.code\s*===/);
    expect(src).not.toMatch(/function clerkCode|function clerkMessage/);
    expect(src).toContain("isUnknownAddress(created.error)");
  });

  it("sends the cause with both signin_error events", () => {
    expect(src.match(/track\("signin_error", \{ stage: "(send|verify)", code: clerkCode\(e\) \?\? "other"/g)).toHaveLength(2);
  });
});

describe("a code already used", () => {
  const src = readFileSync("src/components/alerts/EmailSignIn.tsx", "utf8");
  it("is told apart from other causes", () => {
    expect(isAlreadyVerified({ errors: [{ code: "verification_already_verified" }] })).toBe(true);
    expect(isAlreadyVerified({ errors: [{ code: "form_code_incorrect" }] })).toBe(false);
    expect(isAlreadyVerified(undefined)).toBe(false);
  });
  it("lets sign-in and sign-up go on to the status check", () => {
    expect(src.match(/if \(r\.error && !isAlreadyVerified\(r\.error\)\) throw r\.error;/g)).toHaveLength(2);
    expect(src).toMatch(/missing: mode === "signup" \? signUp\.missingFields/);
  });
});

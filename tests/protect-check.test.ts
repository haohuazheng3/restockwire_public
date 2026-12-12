import { describe, expect, it, vi } from "vitest";
import { passProtectChecks, safeSdkUrl, type ProtectCheckLike } from "@/lib/protectCheck";
import { clerkCode } from "@/lib/clerkError";

// 2026-12-12: a sign-up stuck at status "missing_requirements" / missingFields ["protect_check"] because our own form
// never ran Clerk Protect's challenge. These pin the loop that now runs it.
function attempt(checks: ProtectCheckLike[]) {
  const queue = [...checks];
  const submitted: string[] = [];
  return {
    submitted,
    get protectCheck() { return queue[0] ?? null; },
    async submitProtectCheck({ proofToken }: { proofToken: string }) { submitted.push(proofToken); queue.shift(); return { error: null }; },
  };
}
const check = (token: string): ProtectCheckLike => ({ token, sdkUrl: "https://protect.example/sdk.js" });

describe("passProtectChecks", () => {
  it("does nothing when no challenge is pending", async () => {
    const load = vi.fn();
    expect(await passProtectChecks(attempt([]), null, { load })).toBe(false);
    expect(load).not.toHaveBeenCalled();
  });

  it("runs the challenge, submits its proof, and follows a chain", async () => {
    const a = attempt([check("t1"), check("t2")]);
    const seen: string[] = [];
    const load = vi.fn(async () => ({ default: async (_c: unknown, o: { token: string }) => { seen.push(o.token); return `proof-${o.token}`; } }));
    expect(await passProtectChecks(a, null, { load })).toBe(true);
    expect(seen).toEqual(["t1", "t2"]);
    expect(a.submitted).toEqual(["proof-t1", "proof-t2"]);
  });

  it("fails with a code the form can log when the script will not load or run", async () => {
    const e1 = await passProtectChecks(attempt([check("t")]), null, { load: async () => { throw new Error("csp"); } }).catch((e) => e);
    expect(clerkCode(e1)).toBe("protect_check_script_load_failed");
    const e2 = await passProtectChecks(attempt([check("t")]), null, { load: async () => ({}) }).catch((e) => e);
    expect(clerkCode(e2)).toBe("protect_check_invalid_script");
    const e3 = await passProtectChecks(attempt([check("t")]), null, { load: async () => ({ default: async () => { throw new Error("x"); } }) }).catch((e) => e);
    expect(clerkCode(e3)).toBe("protect_check_execution_failed");
  });

  it("passes on the error Clerk returns for the proof", async () => {
    const a = { protectCheck: check("t"), submitProtectCheck: async () => ({ error: { code: "form_param_invalid" } }) };
    const e = await passProtectChecks(a, null, { load: async () => ({ default: async () => "p" }) }).catch((x) => x);
    expect(clerkCode(e)).toBe("form_param_invalid");
  });

  it("only loads https modules without credentials", () => {
    expect(safeSdkUrl("https://protect.example/sdk.js")).toBe("https://protect.example/sdk.js");
    for (const bad of ["http://x/sdk.js", "data:text/javascript,1", "https://u:p@x/sdk.js", "/sdk.js"]) expect(() => safeSdkUrl(bad)).toThrow();
  });
});

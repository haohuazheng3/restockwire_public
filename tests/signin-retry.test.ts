import { afterEach, describe, expect, it, vi } from "vitest";
import { clearSignInRetry, readSignInRetry, rememberSignInRetry } from "@/lib/signInRetry";
import { readPendingSignIn } from "@/lib/signInResume";

function install() {
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    setItem: (key: string, value: string) => storage.set(key, value),
    getItem: (key: string) => storage.get(key),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal("location", { pathname: "/" });
  return storage;
}

const path = "/?store=R123#notify";
const selection = { phones: [{ model: "duo", storage: "512GB", color: "Star White" }], stores: ["R123"] };
afterEach(() => vi.unstubAllGlobals());
describe("manual recovery from a sign-in loader failure", () => {
  it("retains the selection for a retry without pretending a code was sent", () => {
    install();
    rememberSignInRetry(path, selection, 100);
    expect(readSignInRetry(101)).toEqual({ href: path, set: selection });
    expect(readPendingSignIn(101)).toBeNull();
    clearSignInRetry();
    expect(readSignInRetry(102)).toBeUndefined();
    rememberSignInRetry(path, selection, 100);
    expect(readSignInRetry(120100)).toBeUndefined();
    rememberSignInRetry(path, selection, 100);
    location.pathname = "/account";
    expect(readSignInRetry(105)).toBeUndefined();
  });
  it("never resumes third-party, token or obsolete destinations", () => {
    const storage = install();
    for (const href of ["//example.com", "/\\example.com", "https://example.com", "/?token=s", "/?email=addr", "/?zip=92618"]) {
      rememberSignInRetry(href, undefined, 100);
      expect(readSignInRetry(110)).toBeUndefined();
      expect(storage.size).toBe(0);
    }
    storage.set("alerts:retry-load", "{");
    expect(readSignInRetry(101)).toBeUndefined();
    vi.stubGlobal("sessionStorage", undefined);
    expect(() => rememberSignInRetry(path)).not.toThrow();
    expect(readSignInRetry()).toBeUndefined();
  });
});

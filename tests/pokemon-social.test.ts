import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { availableProviders, endSocialLogin, readSocialLogin, socialDestination, startSocialLogin } from "@/lib/pokemon/social";
import { products } from "@/lib/pokemon/catalog";
import { setupState, setupUrl } from "@/lib/pokemon/setup";

describe("Pokémon social login", () => {
  const storage = new Map<string, string>();
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("shows only enabled login methods, never account-linking-only providers", () => {
    const provider = { enabled: true, authenticatable: true };
    const list = (social: unknown) => availableProviders({ user_settings: { social } });
    expect(availableProviders(null)).toEqual([]);
    expect(list({})).toEqual([]);
    expect(list({ oauth_google: provider, oauth_apple: provider, oauth_slack: provider })).toEqual(["oauth_google", "oauth_apple"]);
    expect(list({ oauth_google: { ...provider, enabled: false }, oauth_apple: provider })).toEqual(["oauth_apple"]);
    expect(list({ oauth_google: { enabled: "true" }, oauth_apple: { ...provider, authenticatable: false } })).toEqual([]);
    expect(list({ oauth_google: { ...provider, strategy: "oauth_slack" } })).toEqual([]);
  });
  it.each([
    "https://example.org", "//example.org", "/pokemon/setup/..", "/account/pokemon#foo", "/account/pokemon/foo",
    "/pokemon/setup?next=https://example.org", "/pokemon/setup?plan=5&plan=10", "/pokemon/setup?checkout=success",
    "/pokemon/setup?picks=%2F%2Fevil.org", "/pokemon/setup?signin=1", "/pokemon/setup?paid=1", "/pokemon/setup?step=1%0A",
  ])("rejects an unsafe or unrelated return target %s", (value) => {
    expect(socialDestination(value)).toBeNull();
    expect(() => startSocialLogin(value, "oauth_google")).toThrow();
    expect(storage.size).toBe(0);
  });
  it("retains a selection only in the initiating tab without requesting checkout", () => {
    const state = setupState({
      step: "3", picks: products.slice(0, 2).map(p => p.id).join(","), caps: "4999.2694", plan: "5", mail: "1", events: "1", exclude: "walmart,costco",
    });
    const next = setupUrl({ ...state, priceRule: { percent: 18, custom: state.ids } });
    const target = startSocialLogin(next, "oauth_google");
    expect(target).toMatch(/^\/pokemon\/sso-callback\?flow=[a-z0-9-]+$/);
    const flow = target.split("=")[1];
    expect(readSocialLogin("different-tab")).toBeNull();
    expect(readSocialLogin(flow)).toEqual({ next, provider: "oauth_google" });
    endSocialLogin();
    expect(readSocialLogin(flow)).toBeNull();
  });
  it("never resumes an abandoned or expired login", () => {
    vi.useFakeTimers();
    const first = startSocialLogin("/account/pokemon?checkout=cancelled", "oauth_apple").split("=")[1];
    const second = startSocialLogin("/pokemon/setup?cancelled=1", "oauth_apple").split("=")[1];
    expect(readSocialLogin(first)).toBeNull();
    expect(readSocialLogin(second)?.next).toBe("/pokemon/setup?cancelled=1");
    vi.advanceTimersByTime(11 * 60_000);
    expect(readSocialLogin(second)).toBeNull();
  });
});

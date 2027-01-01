import { describe, expect, it } from "vitest";
import { aiReferral, setupClick, authMode, goesToStripe } from "@/lib/pokemon/referral";

describe("Pokémon attribution", () => {
  it("keeps only an approved engine label and the kind of evidence", () => {
    expect(aiReferral("?utm_source=chatgpt.com&email=secret", "")).toEqual({ source: "chatgpt", signal: "utm" });
    expect(aiReferral("?utm_source=PeRplExiTy.AI", "https://chatgpt.com")).toEqual({ source: "perplexity", signal: "utm" });
    expect(aiReferral("", "https://chat.openai.com/c/private")).toEqual({ source: "chatgpt", signal: "referrer" });
    for (const [source, host] of [
      ["claude", "claude.ai"], ["perplexity", "www.perplexity.ai"], ["copilot", "copilot.microsoft.com"],
      ["gemini", "gemini.google.com"], ["you", "you.com"], ["deepseek", "chat.deepseek.com"], ["grok", "grok.com"],
    ]) expect(aiReferral("", "https://" + host + "/private?q=query")).toEqual({ source, signal: "referrer" });
  });

  it("never guesses from bare Google, another platform, a substring, or a spoofed host", () => {
    for (const bad of ["https://google.com", "https://bing.com", "https://site.com/?ref=chatgpt.com",
      "https://fakechatgpt.com", "https://claude.ai.test", "https://openai.com@bad.test", "nonsense", "", "ftp://claude.ai"])
      expect(aiReferral("?utm_source=chatgpt.com.evil", bad)).toBeUndefined();
  });

  it("limits clicks to the local wizard and omits IDs, email, and search text", () => {
    const origin = "https://restockwire.com";
    expect(setupClick(new URL(origin + "/pokemon/setup?add=x&focus=y&msrp=1&email=z"), origin))
      .toEqual({ productLink: true, focused: true, msrp: true });
    for (const path of ["https://evil.test/pokemon/setup", "/account", "/pokemon/setup-fake", "/pokemon", "/checkout"])
      expect(setupClick(new URL(path, origin), origin)).toBeUndefined();
  });

  it("distinguishes hosted checkout from an already-paid account redirect", () => {
    expect(goesToStripe("https://checkout.stripe.com/c/pay/example")).toBe(true);
    for (const path of ["https://restockwire.com/account/pokemon?paid=1", "https://checkout.stripe.com.evil", "not-a-url"])
      expect(goesToStripe(path)).toBe(false);
  });

  it("only counts a verified new session as a sign-up", () => {
    expect(authMode("new", "new", "old")).toBe("signup");
    expect(authMode("old", null, "old")).toBe("signin");
    expect(authMode("new", "old")).toBe("unknown");
    expect(authMode("new")).toBe("unknown");
    expect(authMode("", "")).toBe("unknown");
  });
});

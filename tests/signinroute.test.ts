import { describe, expect, it } from "vitest";
import { afterSignInPath, signedInFromCookie } from "@/lib/signInRoute";

describe("where the sign-in page sends someone (lib/signInRoute.ts)", () => {
  it("someone who has paid goes to their account", () => {
    expect(afterSignInPath({ home: "/", paid: true })).toBe("/account");
    expect(afterSignInPath({ next: "/account", home: "/", paid: true })).toBe("/account");
  });
  it("new accounts use the Pokémon editor regardless of their former pickup locale", () => {
    expect(afterSignInPath({ home: "/", paid: false })).toBe("/account/pokemon");
    expect(afterSignInPath({ next: "/account", home: "/", paid: false })).toBe("/account/pokemon");
    expect(afterSignInPath({ home: "/uk", paid: false })).toBe("/account/pokemon");
  });
  it("keeps another page it was asked to return to, and never leaves the site", () => {
    expect(afterSignInPath({ next: "/phone-alerts", home: "/", paid: false })).toBe("/phone-alerts");
    expect(afterSignInPath({ next: "/pricing", home: "/", paid: true })).toBe("/pricing");
    expect(afterSignInPath({ next: "//evil.example", home: "/", paid: true })).toBe("/account");
    expect(afterSignInPath({ next: "https://evil.example", home: "/", paid: false })).toBe("/account/pokemon");
    expect(afterSignInPath({ home: "/in-stock/iphone-duo", paid: false })).toBe("/account/pokemon");
  });
  it("routes only generic sign-ins to an active Pokémon-only dashboard, even after an old Duo subscription", () => {
    for (const next of [null, "/account"]) {
      for (const paid of [true, false]) {
        expect(afterSignInPath({ next, home: "/ja-jp", paid, pokemonOnly: true })).toBe("/account/pokemon");
      }
      expect(afterSignInPath({ next, home: "/ja-jp", paid: true, pokemonOnly: false })).toBe("/account");
      expect(afterSignInPath({ next, home: "/ja-jp", paid: false, pokemonOnly: false })).toBe("/account/pokemon");
    }
  });
  it("keeps explicit setup, checkout, language and account destinations with their full query and fragment", () => {
    for (const next of [
      "/pokemon/setup?step=3&picks=a%2Cb&plan=10", "/account/pokemon?paid=1&add=item", "/account?lang=de-ch",
      "/account#plan", "/account#notify", "/account/cancel", "/checkout/success?session_id=example", "/jp#notify",
    ]) {
      for (const pokemonOnly of [false, true]) {
        for (const paid of [false, true]) expect(afterSignInPath({ next, home: "/", paid, pokemonOnly }), next).toBe(next);
      }
    }
  });
  it("selects a local default for unsafe return destinations", () => {
    for (const next of ["//elsewhere.example", "/\\elsewhere.example", "/\t/elsewhere.example", "https://elsewhere.example"]) {
      expect(afterSignInPath({ next, home: "/", paid: false, pokemonOnly: true })).toBe("/account/pokemon");
    }
  });
  it("reads Clerk's signed-in cookie", () => {
    expect(signedInFromCookie("")).toBe(false);
    expect(signedInFromCookie("rw_consent=1; __client_uat=0; __client_uat_AbC=0")).toBe(false);
    expect(signedInFromCookie("__client_uat=0; __client_uat_AbC=1793662896")).toBe(true);
    expect(signedInFromCookie("a=1; __client_uat=1793662896")).toBe(true);
  });
});

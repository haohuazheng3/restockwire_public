import { describe, expect, it } from "vitest";
import { boardForPath, boards, pokemonAppLaunch } from "@/lib/liveBoards";

const pokemon = { sub: { status: "active" }, limit: 5 };

describe("service-specific navigation", () => {
  it("keeps the product from landing through pricing and account", () => {
    for (const path of ["/", "/pricing", "/pokemon", "/pokemon/us/in-stock", "/pokemon/pricing", "/pokemon/setup", "/account/pokemon", "/account/pokemon/products"]) {
      expect(boards[boardForPath(path)].account).toBe("/account/pokemon");
      expect(boards[boardForPath(path)]).toHaveProperty("pricing", "/pokemon/pricing");
    }
    for (const path of ["/account", "/account/cancel", "/checkout/success", "/phone-alerts", "/account/pokemon-other"]) {
      expect(boards[boardForPath(path)].account).toBe("/account");
    }
  });
  it("recognizes a returning Pokémon-only customer on the generic home page", () => {
    expect(pokemonAppLaunch({ from: "home" }, "free", pokemon)).toBe("/account/pokemon?from=home");
    expect(pokemonAppLaunch({ from: "home" }, "max", pokemon)).toBeNull();
  });
});

describe("installed app launch", () => {
  it("preserves the installed language for a signed-in Pokémon-only subscriber", () => {
    expect(pokemonAppLaunch({ from: "app", lang: "ja-jp" }, "free", pokemon)).toBe("/account/pokemon?from=app&lang=ja-jp");
    expect(pokemonAppLaunch({ from: "app" }, "free", pokemon)).toBe("/account/pokemon?from=app");
  });

  it("respects direct navigation, targeted links, dual plans and unverified access", () => {
    for (const query of [
      {},
      { from: "push" },
      { from: "app", cancel: "1" },
      { from: "app", watch: "abc" },
      { from: ["app", "push"] },
    ])
      expect(pokemonAppLaunch(query, "free", pokemon)).toBeNull();
    expect(pokemonAppLaunch({ from: "app" }, "plus", pokemon)).toBeNull();
    expect(pokemonAppLaunch({ from: "app" }, "free", null)).toBeNull();
    expect(pokemonAppLaunch({ from: "app" }, "free", { ...pokemon, limit: 0 })).toBeNull();
    expect(
      pokemonAppLaunch({ from: "app" }, "free", { ...pokemon, sub: { ...pokemon.sub, status: "incomplete" } }),
    ).toBeNull();
  });
});

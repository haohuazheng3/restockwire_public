// Only Pokémon pages can resume a Pokémon sign-in. A URL can restore
// selected products and prices, never a request to start payment.
const origin = "https://restockwire.com";

export function pokemonDestination(raw?: string | null) {
  if (!raw || !/^\/(pokemon\/setup|account\/pokemon)(?:\?|$)/.test(raw) || /[\\#\t\r\n]/.test(raw)) return;
  const url = new URL(raw, origin);
  if (url.origin !== origin) return;
  return url.pathname + url.search;
}

export function pendingPokemonSetup(raw?: string | null) {
  const href = pokemonDestination(raw);
  if (href && href.length <= 4096 && href.startsWith("/pokemon/setup?step=3&picks=")) return href;
}

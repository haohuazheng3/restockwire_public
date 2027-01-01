import type { Retailer } from "../src/lib/pokemon/catalog";

export function retryAt(status: number, hint: string | null, failures: number, now: number) {
  const value = hint?.trim();
  const deadline = value && /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value || "");
  const transient = status === 429 || status === 408 || status >= 500;
  const delay = transient ? Math.min(20000, 5000 * 2 ** Math.min(2, Math.max(0, failures - 1))) : 60000;
  return Math.max(now + delay, Number.isFinite(deadline) ? deadline : 0);
}

// Only pre-transaction connection refusal can be replayed without ambiguity.
export function poolRefused(err: unknown) {
  for (let i = 0; i < 4 && err && typeof err === "object"; i++) {
    if ("code" in err && err.code === "53300") return true;
    err = "cause" in err ? err.cause : null;
  }
  return false;
}

// Journal only public retailer names, catalog SKUs and a fixed failure category.
// Collapse permanent conflicting fields into a periodic summary, never a new stock state.
export function healthJournal(report: (s: string) => void) {
  const last = new Map<string, number>();
  return (store: Retailer, reason: string, ids: string[], now: number) => {
    const key = store + "/" + reason;
    const fresh = ids.filter((id) => now - (last.get(key + "/" + id) ?? -Infinity) >= 300000);
    if (!fresh.length) return;
    for (const id of fresh) last.set(key + "/" + id, now);
    report("pokemon " + key + " " + fresh.join(","));
  };
}

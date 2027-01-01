import { appendFileSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { Listing } from "../src/lib/pokemon/catalog";

const directory = process.env.POKEMON_METRICS_DIR;
let balance = Number.NaN;
let previousDay = "";
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export function accountBalance(value: unknown) {
  if (value != null && value !== "" && Number.isFinite(Number(value))) {
    balance = Number(value);
  }
}
export function metric(
  group: Listing[],
  start: number,
  ms: number,
  credits: number,
  observations: readonly { state: string; price?: number | null }[],
  saved: boolean,
  phase: "regular" | "offers" | "offer-check" | "lead" | "confirm" = "regular",
) {
  if (!directory) return;
  const today = day(start);
  try {
    if (previousDay !== today) {
      previousDay = today;
      for (const file of readdirSync(directory)) {
        if (/^reads-\d{4}-\d\d-\d\d\.jsonl$/.test(file) && file.slice(6, 16) < day(start - 3 * 86400000))
          unlinkSync(join(directory, file));
      }
    }
    // No customer IDs, request headers, product HTML or payment data.
    appendFileSync(
      join(directory, "reads-" + today + ".jsonl"),
      JSON.stringify([
        start,
        ms,
        phase === "regular" ? group[0].store : group[0].store + "-" + phase,
        group.map((l) => l.sku),
        observations.map((o) => o.state),
        credits,
        saved,
        phase, // Auxiliary calls carry their cost without inflating primary check counts.
        balance,
        Date.now() - start,
      ]) + "\n",
    );
  } catch {
    console.error("metrics write failed");
  }
}

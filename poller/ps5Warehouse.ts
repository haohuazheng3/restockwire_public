import { offers } from "../src/lib/ps5/catalog";
import { warehouse } from "../src/lib/ps5/signals";
import { recordObservations, type Observation } from "../src/lib/ps5/store";
import type { CostcoJournal } from "./costcoJournal";

// One batched warehouse request per store shared with the existing lane.
// The stock projection below is independent of the Pokémon feed and outbox.
const local = offers.filter((o) => o.shop === "costco");
export const psWarehouseIds = local.map((o) => o.sku);
export function projectWarehouses(j: CostcoJournal, save = recordObservations) {
  let last = 0;
  let paused = false;
  const recent = j.db.prepare(`select warehouse,sku,seen,latest,detail,known_at from readings
   where lane='warehouse' and sku in (?,?,?) and seen>=? order by seen`);
  const confirmed = j.db.prepare(`select 1 from changes where lane='warehouse' and sku=? and warehouse=?
  and detected between ? and ? and new='pending' and prior_known='unavailable' limit 1`);
  return async () => {
    const off = j.halted("warehouse") || !!j.recovery("warehouse");
    if (off && paused) return;
    const now = Date.now(),
      barrier = off ? now : last;
    const changes: Observation[] = [];
    const locations: { id: string }[] = JSON.parse(j.get("stores") || "[]");
    const allowed = new Set(locations.map((site) => site.id));
    for (const row of recent.all(...psWarehouseIds, Math.max(now - 30 * 60000, off ? 0 : last + 1))) {
      const o = local.find((x) => x.sku === row.sku),
        id = String(row.warehouse),
        at = Number(row.seen);
      if (!o || !allowed.has(id) || at > now || row.latest === "pending") continue;
      const ok = !off && row.known_at === row.seen && ["available", "unavailable"].includes(String(row.latest));
      const r = warehouse(o, id, ok ? String(row.detail) : "unknown", off ? now : at);
      const notify =
        ok && row.latest === "available" && now - at < 45000 && !!confirmed.get(o.sku, id, at - 22000, at - 1000);
      changes.push({ reading: r, publish: true, confirmed: notify });
    }
    for (let i = 0; i < changes.length; i += 100) await save(changes.slice(i, i + 100));
    paused = off;
    last = Math.max(barrier, ...changes.map((c) => c.reading.observed));
  };
}

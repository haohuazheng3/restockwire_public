import { listings } from "../src/lib/pokemon/catalog";
import { parseQueue } from "./costcoProtocol";
import type { CostcoJournal } from "./costcoJournal";

const supported = new Set(listings.filter(l => l.store === "costco").map(l => l.sku));
type Witness = { sku: string; config_at: number; hash: string; witnessed: number; published: number };
export type QueueSink = (sku: string, witnessed: number, active: boolean) => Promise<void>;

// An integration rule is NOT evidence of an open waiting room or of its SKU.
// Only an operator on this host can attest to both. Two successful checks of
// the same nonempty version are additional guards. Never execute the JS.
function liveVersion(j: CostcoJournal, hash: string, now: number) {
  if (!/^[a-f0-9]{64}$/.test(hash) || j.halted("queue") || j.recovery("queue") || j.get("queue-hash") !== hash) return;
  const cfg = j.db.prepare("select * from configs order by rowid desc limit 1").get();
  if (!cfg || cfg.hash !== hash || !Number(cfg.integrations)) return;
  const version = parseQueue(String(cfg.body));
  if (version.hash !== hash || version.count !== cfg.integrations) return;
  const [latest, prior] = j.db.prepare("select * from requests where lane='queue' order by start desc limit 2").all();
  if (!latest || !prior || [latest, prior].some(r => r.status !== 200 || r.error || r.target !== "config")) return;
  const end = Number(latest.start) + Number(latest.ms);
  const previous = Number(prior.start) + Number(prior.ms);
  if (end > now || now - end >= 55_000 || end - previous < 10_000 || end - previous > 60_000 ||
      previous < Number(cfg.at)) return;
  return Number(cfg.at);
}

export function confirmQueue(j: CostcoJournal, sku: string, hash: string, now = Date.now()) {
  if (!supported.has(sku)) throw new Error("Unknown Costco item.");
  j.atomic(() => {
    const version = liveVersion(j, hash, now);
    if (!version) throw new Error("No fresh, repeated matching Costco queue configuration.");
    const duplicate = j.db.prepare("select 1 from queue_witness where sku=? and (config_at=? or witnessed>?)")
      .get(sku, version, now - 30 * 60_000);
    if (duplicate) throw new Error("This queue was already reviewed.");
    j.db.prepare("insert into queue_witness(sku,config_at,hash,witnessed) values(?,?,?,?)").run(sku, version, hash, now);
  });
}

// Revoke on a changed or stale signal. An untouched config cannot extend a
// witness, and an outage cannot cause an old observation to be announced.
export async function publishQueues(j: CostcoJournal, sink: QueueSink) {
  const rows = j.db.prepare("select * from queue_witness where published in (0,1) order by witnessed").all() as Witness[];
  for (const w of rows) {
    const now = Date.now();
    const current = supported.has(w.sku) && now >= w.witnessed && now - w.witnessed < 60_000 &&
      liveVersion(j, w.hash, now) === w.config_at;
    if (w.published === 1 && current) continue;
    if (current || w.published === 1 || now - w.witnessed < 60_000) await sink(w.sku, w.witnessed, current);
    j.db.prepare("update queue_witness set published=? where sku=? and config_at=?")
      .run(current ? 1 : 2, w.sku, w.config_at);
  }
}

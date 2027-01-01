import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Lane = "online" | "warehouse" | "queue";
export type Recovery = { since: number; target: string; step: number };
export type Observation = "available" | "unavailable" | "unknown" | "invalid";
export type Check = {
  lane: Lane;
  sku: string;
  warehouse: string;
  at: number;
  body: string;
  result: Observation;
  detail: string;
  publicStart?: number | null;
};
export type Attempt = {
  lane: Lane;
  key: string;
  start: number;
  ms: number;
  status: number;
  retry: string | null;
  kpsdk: string | null;
  error: string | null;
};

// This journal belongs to the single advisory-lock holder. Keep the last trusted
// value apart from the latest observation. Warehouse and online readings stay separate.
export class CostcoJournal {
  readonly db: DatabaseSync;
  constructor(readonly root: string) {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(root, "inventory.sqlite"));
    this.db.exec(`
      PRAGMA journal_mode=WAL; PRAGMA busy_timeout=2000; PRAGMA synchronous=FULL;
      PRAGMA cache_size=-2048;
      CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS requests(
        start INTEGER, lane TEXT, target TEXT, status INTEGER, ms INTEGER,
        retry_after TEXT, x_kpsdk_r TEXT, error TEXT);
      CREATE INDEX IF NOT EXISTS req_time ON requests(start);
      CREATE TABLE IF NOT EXISTS readings(
        lane TEXT,sku TEXT,warehouse TEXT,seen INTEGER,latest TEXT,detail TEXT,
        known TEXT,known_at INTEGER,PRIMARY KEY(lane,sku,warehouse));
      CREATE TABLE IF NOT EXISTS changes(
        lane TEXT,sku TEXT,warehouse TEXT,detected INTEGER,old TEXT,new TEXT,detail TEXT,raw TEXT,prior_known TEXT,next_known TEXT);
      CREATE TABLE IF NOT EXISTS configs(at INTEGER,hash TEXT,integrations INTEGER,body TEXT);
      CREATE TABLE IF NOT EXISTS online_outbox(
        id INTEGER PRIMARY KEY,sku TEXT,at INTEGER,available INTEGER,restocked INTEGER,public_start INTEGER);
      CREATE INDEX IF NOT EXISTS online_by_item ON online_outbox(sku,available,id);
      CREATE INDEX IF NOT EXISTS requests_by_lane ON requests(lane,start);
      CREATE TABLE IF NOT EXISTS operator_mail(
        id INTEGER PRIMARY KEY,topic TEXT UNIQUE,message TEXT,created INTEGER,sent INTEGER);
      CREATE TABLE IF NOT EXISTS queue_witness(
        sku TEXT NOT NULL, config_at INTEGER NOT NULL, hash TEXT NOT NULL, witnessed INTEGER NOT NULL,
        published INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(sku,config_at));
      CREATE TABLE IF NOT EXISTS warehouse_outbox(
        warehouse TEXT PRIMARY KEY, sku TEXT NOT NULL, at INTEGER NOT NULL, detail TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS recovery(
        lane TEXT PRIMARY KEY, since INTEGER NOT NULL, target TEXT NOT NULL, step INTEGER NOT NULL);
    `);
    // Keep queued jobs intact on upgrade. Missing provenance is private.
    if (!this.db.prepare("PRAGMA table_info(online_outbox)").all().some(c => c.name === "public_start"))
      this.db.exec("ALTER TABLE online_outbox ADD COLUMN public_start INTEGER");
  }
  atomic<T>(f: () => T) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = f();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  get(key: string) {
    return this.db.prepare("SELECT v FROM kv WHERE k=?").get(key)?.v as string | undefined;
  }
  set(key: string, value: string) {
    this.db.prepare("INSERT OR REPLACE INTO kv VALUES(?,?)").run(key, value);
  }
  note(topic: string, message: string) {
    this.db
      .prepare("INSERT OR IGNORE INTO operator_mail(topic,message,created) VALUES(?,?,?)")
      .run(topic, message, Date.now());
  }
  stopPath(lane: Lane) {
    return join(this.root, lane + ".stop");
  }
  halted(lane: Lane) {
    return existsSync(this.stopPath(lane));
  }
  // A recoverable incident is separate from a manual .stop. Never remove a
  // stop or an operator's observation flag as part of an automated retest.
  recovery(lane: Lane) {
    return this.db.prepare("SELECT since,target,step FROM recovery WHERE lane=?").get(lane) as Recovery | undefined;
  }
  scheduleRecovery(lane: Lane, target: string, at: number, reason: string, retryAt: number) {
    const current = this.recovery(lane);
    const delays = [1, 2, 5, 10, 15];
    const step = current ? Math.min(current.step + 1, delays.length - 1) : 0;
    const next = Math.max(retryAt, at + delays[step] * 60_000);
    // A successful control followed by another bad item must not reset the
    // cooldown. Keep the original failing warehouse until it has been tested.
    this.db.prepare(`INSERT INTO recovery(lane,since,target,step) VALUES(?,?,?,?)
      ON CONFLICT(lane) DO UPDATE SET step=excluded.step`).run(lane, at, target, step);
    if (!current) this.note(
      lane + "-retry-" + at,
      `Costco ${lane} 连续检查失败（${reason}），已暂停常规轮询。下次复测不早于 ${new Date(next).toISOString()}，通过后自动恢复。`,
    );
    return next;
  }
  finishRecovery(lane: Lane) {
    const current = this.recovery(lane);
    if (!current || this.halted(lane)) return;
    this.db.prepare("DELETE FROM recovery WHERE lane=?").run(lane);
    this.set(lane + "-errors", "0");
    if (lane === "online") this.set("online-restored-at", String(Date.now()));
    this.note(
      lane + "-restored-" + current.since,
      `Costco ${lane} 复测通过，已恢复常规轮询。` +
        (lane === "online" && this.observingOnline() ? "人工观察标记仍在，网购提醒保持暂停。" : ""),
    );
  }
  observingOnline() {
    return existsSync(join(this.root, "online.observe")) || !!this.recovery("online");
  }
  stop(lane: Lane, reason: string) {
    const at = new Date().toISOString();
    if (!this.halted(lane))
      writeFileSync(this.stopPath(lane), JSON.stringify({ time: at, reason }), { flag: "wx", mode: 0o600 });
    this.logHalt(lane);
  }
  logHalt(lane: Lane) {
    const marker = JSON.parse(readFileSync(this.stopPath(lane), "utf8"));
    this.note(
      lane + "-halt-" + marker.time,
      "Costco " +
        lane +
        " 已停机。时间 " +
        marker.time +
        "。原因 " +
        marker.reason +
        (marker.status ? " HTTP " + marker.status : "") +
        "。该路只可人工恢复，其余路线独立运行。",
    );
  }
  log(r: Attempt) {
    this.db
      .prepare("INSERT INTO requests VALUES(?,?,?,?,?,?,?,?)")
      .run(r.start, r.lane, r.key, r.status, r.ms, r.retry, r.kpsdk, r.error);
    if (r.start - Number(this.get("pruned") || 0) >= 3600000) {
      this.db.prepare("DELETE FROM requests WHERE start<?").run(r.start - 7 * 86400000);
      this.set("pruned", String(r.start));
    }
  }
  observe(x: Check, confirmed = false): "verify" | "restocked" | "recorded" {
    const { lane, sku, warehouse, at, body, result, detail } = x;
    const prev = this.db
      .prepare("SELECT * FROM readings WHERE lane=? AND sku=? AND warehouse=?")
      .get(lane, sku, warehouse);
    if (prev && Number(prev.seen) >= at) return "recorded";
    const known = prev?.known ?? null;
    const restock = known === "unavailable" && result === "available";
    const verify = restock && (!confirmed || prev?.latest !== "pending");
    const valid = !verify && (result === "available" || result === "unavailable");
    const latest = verify ? "pending" : result;
    const nextKnown = valid ? result : known;
    const changed = prev?.latest !== latest || prev?.detail !== detail || known !== nextKnown;
    if (changed)
      this.db
        .prepare("INSERT INTO changes VALUES(?,?,?,?,?,?,?,?,?,?)")
        .run(lane, sku, warehouse, at, prev?.latest ?? null, latest, detail, body, known, nextKnown);
    this.db
      .prepare("INSERT OR REPLACE INTO readings VALUES(?,?,?,?,?,?,?,?)")
      .run(lane, sku, warehouse, at, latest, detail, nextKnown, valid ? at : (prev?.known_at ?? null));
    const observing = lane === "online" && this.observingOnline();
    const baseline = "online-baseline-" + sku;
    if (observing && !this.get(baseline)) this.set(baseline, "1");
    if (result === "invalid" && changed && !observing)
      this.note("invalid-" + sku + "-" + at, "Costco 货号 " + sku + " 无效（No Data Found），请核对配置。");
    if (verify) return "verify";
    if (valid && lane === "online" && !observing) {
      // Never replay a restock from the trial, including a confirmation that
      // straddles release. Seed each SKU on its first valid public write.
      const seed = !!this.get(baseline);
      this.db
        .prepare("INSERT INTO online_outbox(sku,at,available,restocked,public_start) VALUES(?,?,?,?,?)")
        .run(sku, at, Number(result === "available"), Number(restock && !seed), x.publicStart ?? null);
      if (seed) this.db.prepare("DELETE FROM kv WHERE k=?").run(baseline);
    }
    // The public history alone cannot tell us whether a positive came from
    // two individual reads. Admit only a fresh double-check, never a baseline.
    if (restock && lane === "warehouse" && confirmed && prev?.latest === "pending" &&
        at - Number(prev.seen) >= 1000 && at - Number(prev.seen) <= 22000 &&
        at - Number(prev.known_at) <= 30 * 60_000 && !this.halted(lane) && !this.recovery(lane) &&
        sku === "2007495" && (detail === "INSTOCK" || detail === "LOWSTOCK")) {
      this.db.prepare("INSERT OR REPLACE INTO warehouse_outbox(warehouse,sku,at,detail) VALUES(?,?,?,?)")
        .run(warehouse, sku, at, detail);
    }
    if (restock && lane === "warehouse" && sku === "2007495")
      this.note(
        "warehouse-" + sku + "-" + warehouse + "-" + at,
        "Costco 门店 #" +
          warehouse +
          " 的货号 " +
          sku +
          " 已连续两次显示 " +
          detail +
          "。检测于 " +
          new Date(at).toISOString() +
          "。仅供内部核查，门店库存可能有延迟。",
      );
    return restock ? "restocked" : "recorded";
  }
  queue(hash: string, count: number | null, body: string, at: number) {
    const prev = this.get("queue-hash");
    if (prev === hash) return;
    this.db.prepare("INSERT INTO configs VALUES(?,?,?,?)").run(at, hash, count, body);
    this.set("queue-hash", hash);
    if (prev || count !== 0)
      this.note(
        "queue-" + at,
        "Costco Queue-it 配置有变化，需人工查看。integrations 数量 " +
          (count ?? "解析失败") +
          "，SHA-256 " +
          hash +
          "。完整配置已存入 Linode 的 configs 表。此信号不代表已开队。" +
          (count ? "请在 Costco 官网核对实际等候室及准确货号，确认后按 docs/pokemon.md 执行人工确认。" : ""),
      );
  }
}

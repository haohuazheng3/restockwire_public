import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { allowance, calls, shape, spent, targetAnswer, targetRow, type TargetRow } from "../src/lib/backup/target";

const host = "https://target-scraper.omkar.cloud";

// The key sits in a file beside the worker (or in the service's credentials), never in the code.
function readKey() {
  const direct = process.env.RW_OMKAR_KEY?.trim();
  if (direct) return direct;
  const dirs = [process.env.CREDENTIALS_DIRECTORY, process.argv[1] && dirname(process.argv[1])];
  for (const dir of dirs) {
    if (!dir) continue;
    try {
      const key = readFileSync(join(dir, "omkar.key"), "utf8").trim();
      if (key) return key;
    } catch {
      // Try the next place.
    }
  }
}

type Answer = {
  status: number;
  ms: number;
  left: Record<string, string>;
  rows: TargetRow[];
  missing: number;
  note: string;
};

/**
 * The backup for Target's online lane. For now it only tests itself: it reads the
 * listings once at each start and two of them once a day, and writes what came back.
 */
class TargetBackup {
  private tested: ReturnType<typeof setInterval> | undefined;
  private shaped = false;

  private async ask(path: string, signal: AbortSignal, timeoutMs: number, one: boolean): Promise<Answer | undefined> {
    const key = readKey();
    if (!key) return;
    const begin = Date.now();
    const none = { left: {}, rows: [], missing: 0 };
    try {
      const r = await fetch(host + path, {
        redirect: "error",
        headers: { "API-Key": key },
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      });
      const left = allowance(r.headers);
      if (!r.ok) {
        const body = (await r.text().catch(() => "")).replace(/ok_[0-9a-f]+/gi, "<key>").replace(/\s+/g, " ");
        return { ...none, status: r.status, ms: Date.now() - begin, left, note: body.slice(0, 160) };
      }
      const data: unknown = await r.json();
      if (one) {
        const row = targetRow(data);
        const keys = data && typeof data === "object" ? Object.keys(data).slice(0, 30).join(",") : "-";
        console.warn("target backup shape one", keys);
        return { ...none, rows: row ? [row] : [], status: r.status, ms: Date.now() - begin, left, note: "" };
      }
      if (!this.shaped) {
        this.shaped = true;
        const s = shape(data);
        console.warn(
          "target backup shape",
          "top",
          s.top,
          "product",
          s.product,
          "shipping",
          s.shipping,
          "pricing",
          s.pricing,
        );
      }
      return { ...targetAnswer(data), status: r.status, ms: Date.now() - begin, left, note: "" };
    } catch (err) {
      return { ...none, status: 0, ms: Date.now() - begin, note: err instanceof Error ? err.name : "error" };
    }
  }

  /** One call: up to thirty listings. */
  read(tcins: string[], signal: AbortSignal, timeoutMs = 30_000) {
    if (!tcins.length) return Promise.resolve(undefined);
    return this.ask("/products/bulk?products=" + tcins.map(encodeURIComponent).join(","), signal, timeoutMs, false);
  }

  /** One listing by itself. */
  one(tcin: string, signal: AbortSignal, timeoutMs = 30_000) {
    return this.ask("/products/details?product=" + encodeURIComponent(tcin), signal, timeoutMs, true);
  }

  /**
   * At each start one listing is read by itself and then every listing the way a backup read would go;
   * once a day two of them. A refused call is tried three times, twenty seconds apart.
   * A replaced key, a changed answer or a changed count of requests shows in the journal before the backup is needed.
   */
  selfTest(tcins: string[], signal: AbortSignal) {
    if (this.tested || !tcins.length) return;
    let before: Record<string, string> | undefined;
    const attempt = async (name: string, asked: number, call: () => Promise<Answer | undefined>) => {
      for (let n = 1; n <= 3; n++) {
        if (signal.aborted) return;
        const a = await call();
        if (!a) return;
        const count = (stock: string) => a.rows.filter((row) => row.stock === stock).length;
        const cost = before && Object.keys(a.left).length ? spent(before, a.left) : undefined;
        console.warn(
          "target backup selftest",
          name,
          "try",
          n,
          "status",
          a.status,
          "asked",
          asked,
          "found",
          a.rows.length,
          "missing",
          a.missing,
          "in",
          count("in"),
          "out",
          count("out"),
          "unknown",
          count("unknown"),
          "priced",
          a.rows.filter((row) => row.price).length,
          "ms",
          a.ms,
          "allowance",
          JSON.stringify(a.left),
          "spent",
          cost ?? "-",
          a.note,
        );
        if (a.rows.length)
          console.warn(
            "target backup rows",
            a.rows.map((row) => [row.tcin, row.stock, row.status || "-", row.price ?? "-"].join(":")).join(" "),
          );
        if (Object.keys(a.left).length) before = a.left;
        if (a.status === 200) return;
        await pause(20_000, undefined, { signal }).catch(() => undefined);
      }
    };
    const run = async (list: string[], whole: boolean) => {
      if (whole) await attempt("one", 1, () => this.one(list[0]!, signal));
      for (const [i, group] of calls(list).entries())
        await attempt("call " + (i + 1), group.length, () => this.read(group, signal));
    };
    this.tested = setInterval(() => void run(tcins.slice(0, 2), false), 86_400_000);
    this.tested.unref();
    void run(tcins, true);
  }
}

export const targetBackup = new TargetBackup();

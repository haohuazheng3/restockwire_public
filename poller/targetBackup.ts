import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { allowance, calls, shape, spent, targetAnswer, type TargetRow } from "../src/lib/backup/target";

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

  /** One call: up to thirty listings. */
  async read(tcins: string[], signal: AbortSignal, timeoutMs = 30_000): Promise<Answer | undefined> {
    const key = readKey();
    if (!key || !tcins.length) return;
    const begin = Date.now();
    const none = { left: {}, rows: [], missing: 0 };
    try {
      const r = await fetch(host + "/products/bulk?products=" + tcins.map(encodeURIComponent).join(","), {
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

  /**
   * At each start every listing is read once, the way a backup read would go; once a day two of them.
   * A replaced key, a changed answer or a changed count of requests shows in the journal before the backup is needed.
   */
  selfTest(tcins: string[], signal: AbortSignal) {
    if (this.tested || !tcins.length) return;
    const run = async (list: string[]) => {
      let before: Record<string, string> | undefined;
      for (const [i, group] of calls(list).entries()) {
        if (signal.aborted) return;
        const a = await this.read(group, signal);
        if (!a) return;
        const count = (stock: string) => a.rows.filter((row) => row.stock === stock).length;
        const cost = before ? spent(before, a.left) : undefined;
        console.warn(
          "target backup selftest",
          "call",
          i + 1,
          "status",
          a.status,
          "asked",
          group.length,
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
        before = a.left;
      }
    };
    this.tested = setInterval(() => void run(tcins.slice(0, 2)), 86_400_000);
    this.tested.unref();
    void run(tcins);
  }
}

export const targetBackup = new TargetBackup();

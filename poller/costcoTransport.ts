import { setTimeout as sleep } from "node:timers/promises";
import { costcoOnlineMs, costcoQueueMs } from "../src/lib/pokemon/cadence";
import { curlOnline } from "./costcoCurl";
import { CostcoJournal, type Attempt, type Lane } from "./costcoJournal";
import { isChallenge, type onlineRequest } from "./costcoProtocol";
import { archivePoll, type ArchiveItem } from "./pokemonArchive";

export type Spec = ReturnType<typeof onlineRequest>;
export class BadReading extends Error {}
export class RetryLane extends Error {}

// Only the two inventory endpoints have an automated recovery path. The
// explicit challenge/authorization checks below always take precedence.
function temporary(status: number, error: string) {
  if (status === 404 || status === 408 || (status >= 500 && status < 600)) return true;
  if (status && (status < 200 || status >= 300)) return false;
  return [
    "network", "timeout", "curl failed", "invalid curl response", "missing curl body",
    "unreadable curl body", "unexpected response", "online control not available",
    "missing availability", "invalid online probe", "missing reference warehouse control",
    "incomplete store directory",
  ].includes(error);
}

/**
 * What another loop on Costco's online endpoint may read: when this lane last asked, until when it is held, and
 * whether it is halted. The gold loop yields to it and never the other way round.
 */
export const onlineGate = { last: 0, held: 0, halted: false };

export class CostcoTransport {
  private next = 0;
  private probing = false;
  constructor(
    readonly lane: Lane,
    readonly journal: CostcoJournal,
    readonly signal: AbortSignal,
  ) {
    // A service restart cannot advance a regular slot or bypass a cooldown.
    const last = journal.db.prepare("SELECT start FROM requests WHERE lane=? ORDER BY start DESC LIMIT 1").get(lane);
    // Online starts again at the control. Allow a full rotation since the
    // last request, even if the previous process stopped mid-rotation.
    if (last) this.next = Number(last.start) + (lane === "queue" ? costcoQueueMs : lane === "warehouse" ? 1819 : costcoOnlineMs);
  }
  async wait(ms: number) {
    // Long Retry-After deadlines must not overflow a Node timer into a 1ms retry.
    const deadline = Date.now() + ms;
    while (ms > 0) {
      await sleep(Math.min(ms, 2_147_483_647), undefined, { signal: this.signal });
      ms = deadline - Date.now();
    }
    this.signal.throwIfAborted();
  }
  async retest(probe: (target: string) => Promise<void>) {
    const { journal: j, lane } = this;
    const pending = j.recovery(lane);
    if (!pending || j.halted(lane) || this.probing) throw new RetryLane();
    this.probing = true;
    try {
      // Each read still goes through the same transport, spacing, Retry-After
      // deadline, logging and blocking checks. Interruptions restart the test.
      await probe(pending.target);
      this.signal.throwIfAborted();
      if (j.halted(lane)) throw new RetryLane();
      j.atomic(() => j.finishRecovery(lane));
      console.info("pokemon costco", lane, "retest passed");
    } finally {
      this.probing = false;
    }
  }
  // A single confirmation replaces the normal per-lane wait. The following
  // regular poll will be spaced from this confirmation, never dispatched in a burst.
  confirmIn() {
    this.next = Date.now() + 1500;
  }
  async read<T>(
    key: string,
    spec: Spec,
    interval: number,
    apply: (body: string, time: number, start: number) => T,
    onFailure?: (body: string, time: number, unexpectedBody: boolean) => void,
    observations: ArchiveItem[] = [],
  ) {
    const { lane, journal: j, signal } = this;
    if (j.halted(lane) || (!this.probing && j.recovery(lane))) throw new RetryLane();
    await this.wait(Math.max(this.next, Number(j.get(lane + "-resume") || 0)) - Date.now());
    if (j.halted(lane)) throw new RetryLane();
    const start = Date.now();
    this.next = start + interval;
    if (lane === "online") onlineGate.last = start;
    const log: Attempt = { lane, key, start, ms: 0, status: 0, retry: null, kpsdk: null, error: null };
    let elapsed: number | undefined;
    let body = "",
      blocked = false,
      failure = "network";
    try {
      const r =
        lane === "online"
          ? await curlOnline(spec.url, signal)
          : await fetch(spec.url, {
              ...spec.init,
              redirect: "manual",
              signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
            });
      if ("ms" in r) elapsed = r.ms;
      log.status = r.status;
      log.retry = r.headers.get("retry-after");
      log.kpsdk = r.headers.get("x-kpsdk-r");
      blocked = [401, 403, 429].includes(r.status) || isChallenge(r.headers.get("location") || "");
      failure = "HTTP " + r.status;
      if (blocked) {
        if (typeof r.body !== "string") await r.body?.cancel();
        throw new BadReading(failure);
      }
      if (typeof r.body === "string") {
        body = r.body;
      } else {
        const chunks: Buffer[] = [];
        let size = 0;
        const reader = r.body?.getReader();
        if (reader)
          try {
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              size += value.byteLength;
              if (size > 4 * 1024 * 1024) {
                await reader.cancel();
                throw new BadReading("response too large");
              }
              chunks.push(Buffer.from(value));
            }
          } finally {
            reader.releaseLock();
          }
        body = Buffer.concat(chunks).toString("utf8");
      }
      if (isChallenge(body)) {
        blocked = true;
        throw new BadReading("human verification");
      }
      if ("error" in r && r.error) throw new BadReading(r.error);
      if (r.status < 200 || r.status >= 300) throw new BadReading(failure);
      const at = Date.now();
      log.ms = elapsed ?? at - start;
      failure = "unexpected response";
      return j.atomic(() => {
        const v = apply(body, at, start);
        j.set(lane + "-errors", "0");
        j.log(log);
        return v;
      });
    } catch (err) {
      const at = Date.now();
      log.ms = elapsed ?? at - start;
      log.error =
        err instanceof BadReading
          ? err.message
          : err instanceof Error && err.name === "TimeoutError"
            ? "timeout"
            : failure;
      if (signal.aborted && !blocked) {
        log.error = "shutdown";
        j.log({ ...log, error: "shutdown" });
        throw err;
      }
      const n = Number(j.get(lane + "-errors") || 0) + 1;
      const pause = n >= 2 || this.probing;
      const recover = pause && !blocked && lane !== "queue" && temporary(log.status, log.error);
      if (blocked || (pause && !recover)) j.stop(lane, log.error);
      const retry = log.retry == null ? 0 : /^\d+$/.test(log.retry)
        ? Math.min(8.64e15, at + Number(log.retry) * 1000) : Date.parse(log.retry) || 0;
      j.atomic(() => {
        j.log(log);
        const next = recover ? j.scheduleRecovery(lane, key, at, log.error!, retry) : Math.max(at + 30000, retry);
        j.set(lane + "-resume", String(next));
        if (lane === "online") Object.assign(onlineGate, { held: next, halted: j.halted(lane) });
        j.set(lane + "-errors", String(n));
        onFailure?.(body, at, !blocked && log.status === 200 && !!body.trim());
      });
      console.warn("pokemon costco", lane, key, log.status, log.error,
        j.halted(lane) ? "halted" : recover ? "retest scheduled" : "backoff");
      throw new RetryLane();
    } finally {
      // Capture each real attempt, including failures and rechecks, once.
      // Never archive request URLs/headers or replays of the delivery outbox.
      archivePoll({
        store: "costco", source: key === "directory" ? "costco-directory" : `costco-${lane}`,
        start, ms: log.ms, status: log.status, error: log.error, saved: !log.error, body,
        retest: this.probing || undefined,
        warehouse: lane === "warehouse" && key !== "directory" ? key : lane === "online" ? "847" : undefined,
        items: observations.map((item) => log.error ? { ...item, state: "unknown" } : item),
      });
    }
  }
}

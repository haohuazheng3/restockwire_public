import { transition, type Reading, type State, type Stock } from "./signals";
import { amazonWindowMs } from "./cadence";

type Absence = { state: State; confirmedAt: number; checkedAt: number; dated?: boolean };
const maxRecoveryMs = 5 * 60_000;
// Amazon can show AVAILABLE_DATE for ten minutes before switching the
// same offer to immediate stock. Only an uninterrupted dated sequence
// qualifies for the longer window, followed by both positive checks.
const datedRecoveryMs = 15 * 60_000;

// An unverified response alone cannot establish that a first-party offer
// disappeared. Match the negative states used by Amazon's normal transition.
const confirmedAbsence = new Set<State>(["unavailable", "no_offer", "marketplace", "invitation", "preorder"]);

// The single worker owns these small, independent maps. On restart an
// uncertain row needs a new confirmed baseline. The regular confirmation
// stream stays independent of extra checks even with delayed publication.
const baselines = { member: new Map<string, Absence>(), public: new Map<string, Absence>() };

export function amazonRecoveryBatch() {
  const pending: (() => void)[] = [];

  function check(stream: keyof typeof baselines, key: string, prev: Stock | undefined, obs: Reading, now: Date) {
    const memory = baselines[stream];
    const saved = memory.get(key);
    const at = now.getTime();
    // Wider only while the backup source reads Amazon at its own pace.
    const window = amazonWindowMs();
    const prior = saved && prev && saved.checkedAt === prev.checked_at.getTime() &&
      at > saved.checkedAt && at - saved.checkedAt < window ? saved : undefined;
    const dated = !!prior && (obs.amazonDated === true || (obs.state === "available" && prior.dated)) &&
      (prior.dated || prior.checkedAt === prior.confirmedAt);
    const expired = prior && at - prior.confirmedAt > Math.max(dated ? datedRecoveryMs : maxRecoveryMs, window + 60_000);
    // Restore the negative baseline only when the offer reappears. Keep the
    // actual candidate, streak and price so both positive checks are required.
    // Expiry between the two checks must also disarm a pending recovery.
    const before: Stock | undefined = prev && prior && (expired || obs.state === "available")
      ? { ...prev, state: expired ? "unknown" : prior.state }
      : prev;
    const next = transition(before, obs, now, window);
    let keep: Absence | undefined = prior && !expired ? { ...prior, checkedAt: at, dated } : undefined;
    if (next.streak === 2 && next.state !== "unknown" && next.state !== "unverified") {
      keep = confirmedAbsence.has(next.state) ? { state: next.state, confirmedAt: at, checkedAt: at } : undefined;
    }
    pending.push(() => {
      if (keep) memory.set(key, keep);
      else memory.delete(key);
    });
    return next;
  }
  return { check, commit: () => pending.forEach(write => write()) };
}

/**
 * The member dashboards have no save button (owner, 2027-01-01): a pick is saved as it is made. This is the order
 * the saves go in. One request at a time. Picks made while a request is out wait, and only the latest of them goes
 * next, right after it. A save that fails keeps the latest picks for a retry, and the page must say so.
 */
export type SaveStatus = "saved" | "saving" | "failed";
export type SaveState = { status: SaveStatus; error: string };
export type Saver<T> = ReturnType<typeof createSaver<T>>;

export function createSaver<T>(o: {
  /** What the server holds when the page opens. */
  saved: T;
  key: (value: T) => string;
  /**
   * Sends the picks; `saved` is what the server held before them. Throws when they were not saved. `sure` is
   * false right after a failed save: that request may have arrived, so the server holds `saved` or the failed picks.
   */
  send: (value: T, saved: T, sure: boolean) => Promise<void>;
  onState: (state: SaveState) => void;
  onSaved?: (value: T) => void;
  describe?: (e: unknown) => string;
}) {
  let saved = o.saved;
  // `null` after a failed save: the request may or may not have arrived, so the next picks always go out.
  let savedKey: string | null = o.key(saved);
  let next: { value: T } | null = null;
  let outKey: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dropped = false;
  let ended = false;
  const report = (status: SaveStatus, error = "") => {
    if (!ended) o.onState({ status, error });
  };
  const latest = (): { value: T } | null => next;
  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  async function run(): Promise<void> {
    stop();
    if (outKey !== null || !next || ended) return;
    const { value } = next;
    next = null;
    dropped = false;
    outKey = o.key(value);
    report("saving");
    let error = "";
    try {
      await o.send(value, saved, savedKey !== null);
      saved = value;
      savedKey = outKey;
      if (!ended) o.onSaved?.(value);
    } catch (e) {
      error = o.describe?.(e) || "Couldn\u2019t save. Please try again.";
      savedKey = null;
    }
    outKey = null;
    // Picks changed while this one was out: they go right after it, whether it arrived or not.
    const waiting = latest();
    if (waiting && o.key(waiting.value) !== savedKey) return run();
    next = null;
    if (!error || dropped) return report("saved");
    next = { value };
    report("failed", error);
  }
  return {
    /** The latest picks. They go out after `wait` ms, or right after the request that is out now. */
    push(value: T, wait = 0) {
      if (ended) return;
      const key = o.key(value);
      dropped = false;
      if (outKey !== null) {
        next = key === outKey ? null : { value };
        return;
      }
      stop();
      if (key === savedKey) {
        next = null;
        return report("saved");
      }
      next = { value };
      report("saving");
      if (wait > 0) timer = setTimeout(() => void run(), wait);
      else void run();
    },
    /** The picks cannot be saved as they stand: nothing waits to go out any more. */
    hold() {
      stop();
      dropped = true;
      next = null;
      if (outKey === null) report("saved");
    },
    /** Sends waiting picks now instead of after their pause. */
    flush() {
      if (timer !== null) void run();
    },
    /** After a failed save: the latest picks again. */
    retry() {
      if (outKey === null && next) void run();
    },
    /** The page came back with what the server holds, before anything was saved from here. */
    adopt(value: T) {
      saved = value;
      savedKey = o.key(value);
    },
    savedKey: () => savedKey,
    idle: () => outKey === null && !next,
    end() {
      ended = true;
      stop();
    },
  };
}

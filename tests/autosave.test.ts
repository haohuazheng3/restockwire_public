import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSaver, type SaveState } from "@/lib/autosave";

/**
 * The member dashboards save every pick at once, with no save button (owner, 2027-01-01). This is the queue behind
 * that: one request at a time, the latest picks always win, picks that cannot be saved are never sent, and a save
 * that fails is said and can be sent again. A member must never read "Saved" over picks that were not.
 */
type Picks = string[];
const key = (v: Picks) => v.join(",");

function harness(saved: Picks = ["a"]) {
  const sent: { value: Picks; before: Picks; sure: boolean }[] = [];
  const states: SaveState[] = [];
  const kept: Picks[] = [];
  let settle: { ok: () => void; fail: (e: Error) => void } | null = null;
  const saver = createSaver<Picks>({
    saved,
    key,
    send: (value, before, sure) =>
      new Promise<void>((ok, fail) => {
        sent.push({ value, before, sure });
        settle = { ok, fail };
      }),
    onState: (s) => states.push(s),
    onSaved: (v) => kept.push(v),
    describe: (e) => (e instanceof Error ? e.message : ""),
  });
  const answer = async (error?: string) => {
    const s = settle!;
    settle = null;
    if (error) s.fail(new Error(error));
    else s.ok();
    await vi.advanceTimersByTimeAsync(0);
  };
  const status = () => states[states.length - 1]?.status;
  return { saver, sent, states, kept, answer, status, out: () => settle !== null };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the save queue of the dashboards", () => {
  it("taps in a row are one request, sent after the pause, and the last pick wins", async () => {
    const q = harness();
    q.saver.push(["a", "b"], 250);
    await vi.advanceTimersByTimeAsync(100);
    q.saver.push(["a", "b", "c"], 250);
    await vi.advanceTimersByTimeAsync(100);
    q.saver.push(["a", "c"], 250);
    expect(q.status()).toBe("saving");
    await vi.advanceTimersByTimeAsync(249);
    expect(q.sent).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(q.sent.map((s) => key(s.value))).toEqual(["a,c"]);
    expect(q.sent[0].before).toEqual(["a"]);
    await q.answer();
    expect(q.status()).toBe("saved");
    expect(q.kept).toEqual([["a", "c"]]);
    expect(q.saver.idle()).toBe(true);
  });

  it("one request at a time: picks made while one is out go right after it, in order, only the latest", async () => {
    const q = harness();
    q.saver.push(["a", "b"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(q.sent).toHaveLength(1);
    // Two more picks while the first is on its way. The pause does not apply: they wait for the answer.
    q.saver.push(["a", "b", "c"], 250);
    q.saver.push(["a", "b", "c", "d"], 250);
    await vi.advanceTimersByTimeAsync(5000);
    expect(q.sent).toHaveLength(1);
    expect(q.status()).toBe("saving");
    await q.answer();
    expect(q.sent.map((s) => key(s.value))).toEqual(["a,b", "a,b,c,d"]);
    // The second request is told what the server held by then.
    expect(q.sent[1].before).toEqual(["a", "b"]);
    expect(q.status()).toBe("saving");
    await q.answer();
    expect(q.status()).toBe("saved");
    expect(q.kept.map(key)).toEqual(["a,b", "a,b,c,d"]);
    expect(q.saver.savedKey()).toBe("a,b,c,d");
  });

  it("a pick taken back before it went out sends nothing, and one taken back during a request is not sent twice", async () => {
    const q = harness();
    q.saver.push(["a", "b"], 250);
    q.saver.push(["a"], 250);
    await vi.advanceTimersByTimeAsync(1000);
    expect(q.sent).toHaveLength(0);
    expect(q.status()).toBe("saved");
    q.saver.push(["a", "b"]);
    await vi.advanceTimersByTimeAsync(0);
    q.saver.push(["a", "b", "c"]);
    q.saver.push(["a", "b"]);
    await q.answer();
    expect(q.sent).toHaveLength(1);
    expect(q.status()).toBe("saved");
  });

  it("picks that cannot be saved are not sent, the saved ones stay, and saving resumes once they are valid", async () => {
    const q = harness();
    q.saver.push([], 250);
    // The page found the picks invalid (nothing ticked) before the pause ran out.
    q.saver.hold();
    await vi.advanceTimersByTimeAsync(1000);
    expect(q.sent).toHaveLength(0);
    expect(q.saver.savedKey()).toBe("a");
    expect(q.saver.idle()).toBe(true);
    q.saver.push(["b"], 250);
    await vi.advanceTimersByTimeAsync(250);
    expect(q.sent.map((s) => key(s.value))).toEqual(["b"]);
    // Invalid again while that request is out: what waited is dropped, the request itself still counts.
    q.saver.push(["b", "c"]);
    q.saver.hold();
    await q.answer();
    expect(q.sent).toHaveLength(1);
    expect(q.saver.savedKey()).toBe("b");
    expect(q.status()).toBe("saved");
  });

  it("a save that fails says so and keeps the picks: retry sends the latest ones again", async () => {
    const q = harness();
    q.saver.push(["a", "b"]);
    await vi.advanceTimersByTimeAsync(0);
    await q.answer("Please wait a minute.");
    expect(q.states[q.states.length - 1]).toEqual({ status: "failed", error: "Please wait a minute." });
    expect(q.kept).toEqual([]);
    expect(q.saver.idle()).toBe(false);
    q.saver.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(q.sent.map((s) => key(s.value))).toEqual(["a,b", "a,b"]);
    expect(q.status()).toBe("saving");
    await q.answer();
    expect(q.status()).toBe("saved");
    expect(q.kept.map(key)).toEqual(["a,b"]);
  });

  it("after a failure the next pick goes out by itself, even one equal to what was saved before", async () => {
    const q = harness();
    q.saver.push(["a", "b"]);
    await vi.advanceTimersByTimeAsync(0);
    await q.answer("Network error");
    expect(q.status()).toBe("failed");
    // The failed request may have arrived, so going back to the old picks is sent too.
    q.saver.push(["a"], 250);
    expect(q.status()).toBe("saving");
    await vi.advanceTimersByTimeAsync(250);
    expect(q.sent.map((s) => key(s.value))).toEqual(["a,b", "a"]);
    // The sender is told that nobody knows what the server holds, so it can send everything.
    expect(q.sent.map((s) => s.sure)).toEqual([true, false]);
    await q.answer();
    expect(q.status()).toBe("saved");
  });

  it("a failure with newer picks waiting sends those, and reports the failure only if they fail too", async () => {
    const q = harness();
    q.saver.push(["a", "b"]);
    await vi.advanceTimersByTimeAsync(0);
    q.saver.push(["a", "c"]);
    await q.answer("Network error");
    expect(q.sent.map((s) => key(s.value))).toEqual(["a,b", "a,c"]);
    expect(q.states.some((s) => s.status === "failed")).toBe(false);
    await q.answer("Network error");
    expect(q.status()).toBe("failed");
    q.saver.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(key(q.sent[2].value)).toBe("a,c");
  });

  it("flush sends waiting picks now (Enter, leaving a price box, leaving the page), and end stops the queue", async () => {
    const q = harness();
    q.saver.push(["a", "b"], 700);
    q.saver.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(q.sent).toHaveLength(1);
    await q.answer();
    // Nothing waiting: flush and retry do nothing.
    q.saver.flush();
    q.saver.retry();
    await vi.advanceTimersByTimeAsync(1000);
    expect(q.sent).toHaveLength(1);
    q.saver.push(["a"], 700);
    q.saver.end();
    await vi.advanceTimersByTimeAsync(5000);
    expect(q.sent).toHaveLength(1);
    const n = q.states.length;
    q.saver.push(["z"]);
    expect(q.states).toHaveLength(n);
  });

  it("the page coming back with newer saved picks is adopted without a request", async () => {
    const q = harness();
    q.saver.adopt(["a", "b"]);
    q.saver.push(["a", "b"], 250);
    await vi.advanceTimersByTimeAsync(1000);
    expect(q.sent).toHaveLength(0);
    expect(q.status()).toBe("saved");
  });
});

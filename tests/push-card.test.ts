/**
 * The notifications card sat on "Checking…" until the app was opened again (2026-12-04): its check awaited
 * register(), which queues behind the sw.js download PwaBoot starts on every open, then the session and two requests.
 * It now uses the registration that is there, and opens on what the device knew at its last check.
 * And "Cancel subscription" under the Plan header is a button, not underlined text.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { urlBase64ToBytes } from "@/lib/push/payload";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
const HOUR = 3600_000;

/* ------------------------------------------------------------------ the card: "Checking…" */

const KEY = "BA" + "A".repeat(85);

/** One phone's browser: storage, a registered service worker with a subscription, and a server that can be slow. */
function browser() {
  const store = new Map<string, string>();
  const state = {
    permission: "granted" as NotificationPermission, standalone: true,
    /** register() resolves only when this is called: an update() ahead of it in the queue is still downloading sw.js. */
    releaseRegister: null as (() => void) | null, registerCalls: 0,
    hasRegistration: true,
    /** How the server answers: a status, "hang" (no answer at all) or "offline". */
    get: 200 as number | "hang" | "offline", post: 200 as number | "hang" | "offline",
    serverHas: true, posts: 0,
  };
  const endpoint = "https://web.push.apple.com/Q1-" + "x".repeat(12);
  const sub = {
    endpoint, expirationTime: null, options: { applicationServerKey: new Uint8Array(urlBase64ToBytes(KEY)).buffer as ArrayBuffer },
    toJSON: () => ({ endpoint, keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } }), unsubscribe: async () => true,
  };
  const reg = { active: {}, update: async () => undefined, pushManager: { getSubscription: async () => sub, subscribe: async () => sub } };
  const answer = (how: number | "hang" | "offline", body: unknown, signal?: AbortSignal) => {
    if (how === "offline") return Promise.reject(new TypeError("Load failed"));
    if (how === "hang") return new Promise<Response>((_, reject) => signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    return Promise.resolve(new Response(JSON.stringify(body), { status: how }));
  };
  const install = () => {
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } });
    vi.stubGlobal("caches", { open: async () => ({}), delete: async () => true });
    vi.stubGlobal("Notification", { get permission() { return state.permission; } });
    vi.stubGlobal("window", { matchMedia: () => ({ matches: state.standalone }), navigator: {}, PushManager: class {}, Notification: {}, setTimeout, clearTimeout });
    vi.stubGlobal("navigator", {
      userAgent: IPHONE, maxTouchPoints: 5,
      serviceWorker: {
        getRegistration: async () => (state.hasRegistration ? reg : undefined),
        register: () => { state.registerCalls++; return new Promise((resolve) => { state.releaseRegister = () => resolve(reg); }); },
        ready: Promise.resolve(reg),
      },
    });
    vi.stubGlobal("fetch", (_url: string, init?: { method?: string; signal?: AbortSignal }) => {
      if ((init?.method ?? "GET") === "POST") { state.posts++; return answer(state.post, { id: "row" }, init?.signal); }
      return answer(state.get, { devices: state.serverHas ? [{ endpointHash: endpoint.slice(-12), disabledAt: null }] : [] }, init?.signal);
    });
  };
  const open = async () => { vi.resetModules(); install(); return import("@/lib/push/client"); };
  /** The record a successful POST leaves on the device, `agoMs` old. */
  const synced = (agoMs: number) => store.set("pc:push:sync", JSON.stringify({ endpoint, at: Date.now() - agoMs }));
  return { state, store, sub: sub as unknown as PushSubscription, open, synced };
}

beforeEach(() => { vi.unstubAllGlobals(); });
afterEach(() => { vi.useRealTimers(); });

describe("the notifications card does not sit on \"Checking…\"", () => {
  it("uses the registration that is there: register() queued behind a download is never awaited", async () => {
    const b = browser();
    const c = await b.open();
    expect((await c.currentSubscription())?.endpoint).toBe(b.sub.endpoint);
    expect(b.state.registerCalls).toBe(0);
    expect(await c.registerSw()).not.toBeNull();
    expect(b.state.registerCalls).toBe(0);
  });

  it("registers where there is no worker yet (a first visit)", async () => {
    const b = browser();
    b.state.hasRegistration = false;
    const c = await b.open();
    const waiting = c.registerSw();
    await Promise.resolve(); await Promise.resolve();
    expect(b.state.registerCalls).toBe(1);
    b.state.releaseRegister!();
    expect(await waiting).not.toBeNull();
  });

  it("knows it was on: allowed, not turned off, and the server stored this device", async () => {
    const b = browser();
    const c = await b.open();
    expect(c.knownOn()).toBe(false); // never stored: "Checking…" is the truth
    b.synced(40 * 24 * HOUR); // a record of any age: the check that follows repairs whatever changed
    expect(c.knownOn()).toBe(true);
    b.state.permission = "denied";
    expect(c.knownOn()).toBe(false);
    b.state.permission = "default";
    expect(c.knownOn()).toBe(false);
    b.state.permission = "granted";
    b.state.standalone = false; // an iPhone in Safari cannot have notifications at all
    expect(c.knownOn()).toBe(false);
    b.state.standalone = true;
    await c.turnOffPush(); // "Turn off" clears the record and is remembered
    expect(c.knownOn()).toBe(false);
  });

  it("the card shows it before anything slow, only over \"Checking…\", and never for a signed-out session", () => {
    const hook = readFileSync("src/components/push/usePush.ts", "utf8");
    const evaluate = hook.slice(hook.indexOf("const evaluate = useCallback"), hook.indexOf("const turnOn = useCallback"));
    const at = evaluate.indexOf('if (knownOn() && !(isLoaded && !isSignedIn)) setStatus((s) => (s === "checking" ? "on" : s));');
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(evaluate.indexOf("await currentSubscription()"));
    expect(at).toBeLessThan(evaluate.indexOf("if (!isLoaded) return;"));
    expect(at).toBeGreaterThan(evaluate.indexOf("if (stale()) return;")); // a tap made meanwhile is not written over
  });

  it("a server that never answers cannot hold the check: both requests give up, and a known device stays on", async () => {
    vi.useFakeTimers();
    const b = browser();
    b.state.get = "hang"; b.state.post = "hang";
    const c = await b.open();
    b.synced(2 * 24 * HOUR); // the daily touch is due
    const devices = c.fetchDevices();
    await vi.advanceTimersByTimeAsync(c.NET_LIMIT_MS);
    expect(await devices).toEqual({ status: 0, devices: null });
    const outcome = c.reconcileSubscription(b.sub, { probe: true });
    await vi.advanceTimersByTimeAsync(2 * c.NET_LIMIT_MS);
    expect(await outcome).toBe("fresh");
    expect(b.state.posts).toBe(1);
  });

  it("only the daily touch failed: still on. The server saying it has no such device, or a first save failing: an error", async () => {
    const b = browser();
    const c = await b.open();
    b.synced(2 * 24 * HOUR);
    b.state.post = 503;
    expect(await c.reconcileSubscription(b.sub, { probe: true })).toBe("fresh");
    b.state.post = "offline";
    expect(await c.reconcileSubscription(b.sub, { probe: true })).toBe("fresh");
    b.state.serverHas = false; // removed from the device list elsewhere, or disabled after a 410
    expect(await c.reconcileSubscription(b.sub, { probe: true })).toBe("error");
    b.state.serverHas = true;
    b.state.post = 400; // the server refused it: not a connection problem
    expect(await c.reconcileSubscription(b.sub, { probe: true })).toBe("error");
    b.store.delete("pc:push:sync"); // never stored
    b.state.post = "offline";
    expect(await c.reconcileSubscription(b.sub, { probe: true })).toBe("error");
    b.state.post = 200;
    expect(await c.reconcileSubscription(b.sub, { probe: true })).toBe("synced");
    expect(c.knownOn()).toBe(true);
  });
});

describe("\"Cancel subscription\" under the Plan header", () => {
  it("is an ordinary secondary button with a hairline, not underlined text and not the red of the confirm step", () => {
    const panel = readFileSync("src/components/alerts/PlanPanel.tsx", "utf8");
    const link = panel.slice(panel.indexOf("export function CancelPlanLink"), panel.indexOf("/** Second step of \"Cancel subscription\""));
    expect(link).toMatch(/className="btn btn-ghost btn-sm[ "]/);
    expect(link).toContain('border: "1px solid var(--line-2)"');
    expect(link).not.toContain("underline");
    expect(link).not.toContain("var(--bad)");
  });
});

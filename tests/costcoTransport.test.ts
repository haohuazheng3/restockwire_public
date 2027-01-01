import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { curlOnline } from "../poller/costcoCurl";
import { CostcoJournal, type Lane } from "../poller/costcoJournal";
import { onlineRequest, queueRequest } from "../poller/costcoProtocol";
import { BadReading, CostcoTransport, RetryLane } from "../poller/costcoTransport";

const start = Date.parse("2026-12-22T00:00:00Z");
const sku = "2007495";
const spec = onlineRequest(sku, "test-identifier");
const request = vi.fn<typeof fetch>();
vi.mock("../poller/costcoCurl", () => ({
  curlOnline: vi.fn(async (url: string, signal: AbortSignal) => {
    const r = await request(url, { signal });
    return { status: r.status, headers: r.headers, body: await r.text() };
  }),
}));
let root: string;
let journal: CostcoJournal;

beforeEach(() => {
  vi.mocked(curlOnline).mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: start });
  vi.stubGlobal("fetch", request.mockReset());
  vi.spyOn(console, "warn").mockImplementation(() => {});
  root = mkdtempSync(join(tmpdir(), "costco-transport-"));
  journal = new CostcoJournal(root);
});

afterEach(() => {
  journal.db.close();
  rmSync(root, { recursive: true, force: true });
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function transport(lane: Lane = "online", signal = new AbortController().signal) {
  const t = new CostcoTransport(lane, journal, signal);
  // Advance only the test clock, preserving backoff calculations and the SQLite state.
  vi.spyOn(t, "wait").mockImplementation(async (ms) => {
    signal.throwIfAborted();
    if (ms > 0) vi.setSystemTime(Date.now() + ms);
  });
  return t;
}

function restart() {
  journal.db.close();
  journal = new CostcoJournal(root);
  return transport();
}

function attempts() {
  return journal.db.prepare("SELECT * FROM requests ORDER BY rowid").all();
}

describe("Costco direct transport", () => {
  it("records timing, HTTP status and requested response headers without storing the client identifier", async () => {
    const t = transport();
    request.mockImplementationOnce(async () => {
      vi.setSystemTime(start + 157);
      return new Response("data", { headers: { "Retry-After": "10", "x-kpsdk-r": "1-A" } });
    });
    const apply = vi.fn(() => "committed");
    await expect(t.read(sku, spec, 2300, apply)).resolves.toBe("committed");
    expect(curlOnline).toHaveBeenCalledWith(spec.url, expect.any(AbortSignal));
    expect(apply).toHaveBeenCalledWith("data", start + 157, start);
    expect(attempts()).toEqual([
      {
        start,
        lane: "online",
        target: sku,
        status: 200,
        ms: 157,
        retry_after: "10",
        x_kpsdk_r: "1-A",
        error: null,
      },
    ]);
    expect(JSON.stringify(attempts())).not.toContain("test-identifier");
  });

  it("keeps Queue-it on fetch with manual redirects and the original timeout", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    request.mockResolvedValueOnce(new Response("unchanged"));
    await transport("queue").read("config", queueRequest(), 30_000, vi.fn());
    expect(request).toHaveBeenCalledWith(
      queueRequest().url,
      expect.objectContaining({ redirect: "manual", signal: expect.any(AbortSignal) }),
    );
    expect(timeout).toHaveBeenCalledWith(18_000);
    expect(curlOnline).not.toHaveBeenCalled();
  });

  it("measures request spacing from the start, not the end of the prior response", async () => {
    const t = transport();
    request.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 225);
      return new Response("data");
    });
    await t.read(sku, spec, 2300, vi.fn());
    await t.read(sku, spec, 2300, vi.fn());
    expect(attempts().map((row) => row.start)).toEqual([start, start + 2300]);
  });

  it("waits at least 30 seconds after a failure, even over a restart, and clears consecutive failures on success", async () => {
    const apply = vi.fn();
    const fail = vi.fn();
    request.mockImplementationOnce(async () => {
      vi.setSystemTime(start + 831);
      return new Response("temporary", { status: 503, headers: { "retry-after": "2" } });
    });
    await expect(transport().read(sku, spec, 2300, apply, fail)).rejects.toBeInstanceOf(RetryLane);
    expect(fail).toHaveBeenCalledWith("temporary", start + 831, false);
    expect(apply).not.toHaveBeenCalled();
    expect(journal.halted("online")).toBe(false);
    expect(journal.get("online-errors")).toBe("1");
    expect(request).toHaveBeenCalledTimes(1);
    const t = restart();
    request.mockResolvedValueOnce(new Response("ok")).mockRejectedValueOnce(new TypeError("network failure"));
    await t.read(sku, spec, 2300, apply);
    expect(attempts()[1].start).toBe(start + 831 + 30_000);
    expect(journal.get("online-errors")).toBe("0");
    await expect(t.read(sku, spec, 2300, apply)).rejects.toBeInstanceOf(RetryLane);
    expect(journal.halted("online")).toBe(false);
    expect(attempts()[2]).toMatchObject({ status: 0, error: "network" });
  });

  it.each(["120", new Date(start + 120_000).toUTCString()])(
    "respects a longer Retry-After value (%s)",
    async (retry) => {
      request
        .mockResolvedValueOnce(new Response("", { status: 503, headers: { "retry-after": retry } }))
        .mockResolvedValueOnce(new Response("ok"));
      const t = transport();
      await expect(t.read(sku, spec, 2300, vi.fn())).rejects.toBeInstanceOf(RetryLane);
      await t.read(sku, spec, 2300, vi.fn());
      expect(attempts()[1].start).toBe(start + 120_000);
    },
  );

  it("keeps an unsafe request error locked on restart and alerts once without stopping other lanes", async () => {
    const apply = vi.fn();
    request
      .mockRejectedValueOnce(new DOMException("timed out", "TimeoutError"))
      .mockResolvedValueOnce(new Response("invalid request", { status: 400 }));
    await expect(transport().read(sku, spec, 2300, apply)).rejects.toBeInstanceOf(RetryLane);
    expect(attempts()[0]).toMatchObject({ status: 0, error: "timeout" });
    await expect(restart().read(sku, spec, 2300, apply)).rejects.toBeInstanceOf(RetryLane);
    expect(journal.halted("online")).toBe(true);
    expect(journal.recovery("online")).toBeUndefined();
    expect(journal.halted("warehouse")).toBe(false);
    expect(journal.halted("queue")).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    vi.setSystemTime(start + 86_400_000);
    const halted = restart();
    journal.logHalt("online");
    await expect(halted.read(sku, spec, 2300, apply)).rejects.toBeInstanceOf(RetryLane);
    expect(request).toHaveBeenCalledTimes(2);
    expect(attempts()).toHaveLength(2);
    expect(journal.db.prepare("SELECT topic FROM operator_mail").all()).toHaveLength(1);
    request.mockResolvedValueOnce(new Response("unchanged"));
    await transport("queue").read("config", queueRequest(), 30_000, apply);
    expect(request).toHaveBeenCalledTimes(3);
    expect(journal.halted("online")).toBe(true);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it.each([
    [401, "", ""],
    [403, "", ""],
    [429, "", ""],
    [302, "", "https://example.invalid/captcha"],
    [200, "<title>Verify you are human</title>", ""],
    [503, "<HTML><body>Robot check</body></HTML>", ""],
  ] as const)("immediately locks on a blocked response %i %s %s", async (status, body, location) => {
    const apply = vi.fn();
    const t = transport();
    request.mockResolvedValueOnce(
      new Response(body, {
        status,
        headers: { "retry-after": "300", "x-kpsdk-r": "restricted", location },
      }),
    );
    await expect(t.read(sku, spec, 2300, apply)).rejects.toBeInstanceOf(RetryLane);
    expect(journal.halted("online")).toBe(true);
    expect(attempts()[0]).toMatchObject({
      status,
      retry_after: "300",
      x_kpsdk_r: "restricted",
      error: expect.any(String),
    });
    vi.setSystemTime(start + 600_000);
    await expect(t.read(sku, spec, 2300, apply)).rejects.toBeInstanceOf(RetryLane);
    expect(apply).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("records parser failures without committing a partial successful observation", async () => {
    const onFailure = vi.fn();
    const t = transport();
    request.mockResolvedValueOnce(new Response("not-json")).mockResolvedValueOnce(new Response("{}"));
    await expect(
      t.read(
        sku,
        spec,
        2300,
        (body) => {
          journal.set("untrusted", "partial");
          return JSON.parse(body);
        },
        onFailure,
      ),
    ).rejects.toBeInstanceOf(RetryLane);
    expect(journal.get("untrusted")).toBeUndefined();
    expect(onFailure).toHaveBeenCalledWith("not-json", start, true);
    expect(attempts()[0]).toMatchObject({ error: "unexpected response" });
    await expect(
      t.read(sku, spec, 2300, () => {
        throw new BadReading("invalid control");
      }),
    ).rejects.toBeInstanceOf(RetryLane);
    expect(attempts()[1]).toMatchObject({ error: "invalid control" });
    expect(journal.halted("online")).toBe(true);
  });

  it("never passes an oversized fetch stream to the parser", async () => {
    const apply = vi.fn();
    request.mockResolvedValueOnce(new Response(new Uint8Array(4 * 1024 * 1024 + 1)));
    await expect(transport("queue").read("config", queueRequest(), 30_000, apply)).rejects.toBeInstanceOf(RetryLane);
    expect(apply).not.toHaveBeenCalled();
    expect(attempts()[0]).toMatchObject({ error: "response too large" });
  });

  it("does not turn shutdown into a failed poll or a halt", async () => {
    const stop = new AbortController();
    const t = transport("online", stop.signal);
    request.mockImplementationOnce(async () => {
      stop.abort();
      throw stop.signal.reason;
    });
    const onFailure = vi.fn();
    await expect(t.read(sku, spec, 2300, vi.fn(), onFailure)).rejects.toMatchObject({ name: "AbortError" });
    expect(journal.halted("online")).toBe(false);
    expect(journal.get("online-errors")).toBeUndefined();
    expect(onFailure).not.toHaveBeenCalled();
    expect(attempts()[0]).toMatchObject({ error: "shutdown" });
    await expect(t.read(sku, spec, 2300, vi.fn())).rejects.toMatchObject({ name: "AbortError" });
    expect(request).toHaveBeenCalledTimes(1);
  });
});

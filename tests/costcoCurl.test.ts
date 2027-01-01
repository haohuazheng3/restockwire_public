import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flush } from "../poller/costcoDirect";
import { CostcoJournal } from "../poller/costcoJournal";
import { onlineRequest, parseOnline } from "../poller/costcoProtocol";
import { CostcoTransport, RetryLane } from "../poller/costcoTransport";

const run = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  execFile: run,
}));

const sku = "2007501";
const spec = onlineRequest(sku, "test-client");
const good = JSON.stringify({ isAvailable: true, inventoryFlag: "1", errorParam: {}, itemNumber: sku });
const unavailable = JSON.stringify({ isAvailable: false, inventoryFlag: "0", errorParam: {}, itemNumber: sku });
let j: CostcoJournal;
let t: CostcoTransport;

beforeEach(() => {
  run.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("no fallback");
    }),
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
  j = new CostcoJournal(mkdtempSync(join(tmpdir(), "costco-curl-test-")));
  t = new CostcoTransport("online", j, new AbortController().signal);
  vi.spyOn(t, "wait").mockResolvedValue();
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  j.db.close();
  rmSync(j.root, { recursive: true, force: true });
});

function respond(status: number, body: string, exit?: number | string, extra = "") {
  run.mockImplementationOnce((file, args, options, done) => {
    if (status) {
      writeFileSync(
        args[4],
        "HTTP/1.1 103 Early Hints\r\nRetry-After: 99\r\n\r\nHTTP/2 " +
          status +
          "\r\nRetry-After: 35\r\nX-Kpsdk-R: abc\r\n" +
          extra +
          "\r\n",
      );
      writeFileSync(args[6], body);
    }
    done(exit ? { code: exit, message: spec.url } : null, exit === "ENOENT" ? "" : (status || "000") + " 0.231");
  });
}

function poll() {
  return t.read(sku, spec, 2300, (body) => parseOnline(body, sku));
}

describe("online system curl", () => {
  it.each([
    [good, "available"],
    [unavailable, "unavailable"],
    ['{"errorParam":{"Reason":"No Data Found"}}', "invalid"],
  ])("reads the 200 response %s as %s", async (body, expected) => {
    respond(200, body);
    await expect(poll()).resolves.toBe(expected);
    const [file, args, options] = run.mock.calls[0];
    expect(file).toBe("/usr/bin/curl");
    const dir = dirname(args[4]);
    expect(args).toEqual([
      "-sS",
      "--max-time",
      "15",
      "-D",
      join(dir, "headers"),
      "-o",
      join(dir, "body"),
      "-w",
      "%{http_code} %{time_total}",
      spec.url,
    ]);
    expect(options.env).toEqual({ HOME: dir, CURL_HOME: dir, LC_ALL: "C", NODE_ENV: "production" });
    expect(options.shell).toBeFalsy();
    expect(existsSync(dir)).toBe(false);
    expect(j.db.prepare("SELECT * FROM requests").get()).toMatchObject({
      status: 200,
      retry_after: "35",
      x_kpsdk_r: "abc",
      ms: 231,
      error: null,
    });
  });

  it.each([
    [429, "slow down", undefined, ""],
    [403, "denied", undefined, ""],
    [200, "Verify you are human", undefined, ""],
    [302, "", undefined, "Location: /captcha\r\n"],
    [429, "partial", 28, ""],
    [200, "captcha", 18, ""],
  ] as const)("halts immediately on %s %s", async (code, body, exit, extra) => {
    respond(code, body, exit, extra);
    await expect(poll()).rejects.toBeInstanceOf(RetryLane);
    expect(j.halted("online")).toBe(true);
    expect(j.halted("warehouse")).toBe(false);
    expect(j.halted("queue")).toBe(false);
    await expect(poll()).rejects.toBeInstanceOf(RetryLane);
    expect(run).toHaveBeenCalledTimes(1);
    expect(j.db.prepare("SELECT * FROM operator_mail").all()).toHaveLength(1);
    expect(j.db.prepare("SELECT * FROM requests").get()).toMatchObject({
      status: code,
      retry_after: "35",
      x_kpsdk_r: "abc",
      error: expect.any(String),
    });
  });

  it.each([
    [0, 28, "timeout"],
    [0, "ENOENT", "curl unavailable"],
    [200, 18, "curl failed"],
    [200, 28, "timeout"],
  ] as const)("fails closed with HTTP %s and exit %s", async (status, exit, error) => {
    respond(status, good, exit);
    await expect(poll()).rejects.toBeInstanceOf(RetryLane);
    expect(j.halted("online")).toBe(false);
    const row = j.db.prepare("SELECT * FROM requests").get()!;
    expect(row).toMatchObject({ status, error });
    expect(JSON.stringify(row)).not.toContain("test-client");
    expect(Number(j.get("online-resume"))).toBeGreaterThanOrEqual(Number(row.start) + 30000);
    expect(existsSync(dirname(run.mock.calls[0][1][4]))).toBe(false);
    respond(status, good, exit);
    await expect(poll()).rejects.toBeInstanceOf(RetryLane);
    expect(j.halted("online")).toBe(exit === "ENOENT");
    expect(!!j.recovery("online")).toBe(exit !== "ENOENT");
    // A failed transfer never lets an ordinary call through, including
    // when the response headers already reported HTTP 200.
    await expect(poll()).rejects.toBeInstanceOf(RetryLane);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("keeps trial changes local over restarts and releases without replaying a pending restock", async () => {
    const flag = join(j.root, "online.observe");
    writeFileSync(flag, "");
    let at = Date.now() - 1000;
    const check = (result: "available" | "unavailable", confirmed = false) =>
      j.observe({ sku, warehouse: "847", lane: "online", at: ++at, body: result, result, detail: result }, confirmed);
    const sink = vi.fn();
    check("unavailable");
    expect(check("available")).toBe("verify");
    check("available", true);
    check("unavailable");
    expect(check("available")).toBe("verify");
    expect(j.db.prepare("SELECT * FROM changes").all()).toHaveLength(5);
    expect(j.db.prepare("SELECT * FROM online_outbox").all()).toHaveLength(0);
    j.db.close();
    j = new CostcoJournal(j.root);
    await flush(j, sink);
    expect(sink).not.toHaveBeenCalled();
    rmSync(flag);
    check("available", true);
    await flush(j, sink);
    expect(sink).toHaveBeenCalledWith(sku, at, true, false, null);
    check("unavailable");
    expect(check("available")).toBe("verify");
    check("available", true);
    await flush(j, sink);
    expect(sink).toHaveBeenLastCalledWith(sku, at, true, true, null);
  });
});

import { it, vi, expect, afterEach } from "vitest";
import { sharePublic } from "../src/lib/ps5/publicCache";
const regional = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock("@vercel/functions", () => ({ getCache: () => regional }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
it("coalesces simultaneous public requests but blocks on expired data after an idle gap", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(500000);
  vi.stubEnv("VERCEL", "1");
  let reply = 0;
  const source = vi.fn(async () => [++reply]);
  const read = sharePublic("online", 10, source);
  regional.get.mockResolvedValue({ at: 1000, rows: [-1] });
  expect(await Promise.all([read(), read(), read()])).toEqual([[1], [1], [1]]);
  expect(source).toHaveBeenCalledTimes(1);
  vi.setSystemTime(509999);
  expect(await read()).toEqual([1]);
  vi.setSystemTime(510000);
  expect(await read()).toEqual([2]);
  vi.setSystemTime(870000);
  expect(await read()).toEqual([3]);
  expect(source).toHaveBeenCalledTimes(3);
});
it("does not extend the lifetime of cross-instance snapshots or trust future timestamps", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(100000);
  vi.stubEnv("VERCEL", "1");
  const source = vi.fn(async () => [3]);
  const read = sharePublic("online", 10, source);
  regional.get.mockResolvedValueOnce({ at: 90001, rows: [1] }).mockResolvedValueOnce({ at: 110000, rows: [2] });
  expect(await read()).toEqual([1]);
  expect(source).not.toHaveBeenCalled();
  vi.setSystemTime(100001);
  expect(await read()).toEqual([3]);
  expect(source).toHaveBeenCalledTimes(1);
});
it("does not retain empty live responses, failed database reads or cache errors", async () => {
  vi.stubEnv("VERCEL", "1");
  const source = vi
    .fn<() => Promise<number[]>>()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce([])
    .mockResolvedValue([5]);
  regional.get.mockRejectedValueOnce(new Error("miss"));
  regional.set.mockRejectedValueOnce(new Error("unavailable"));
  const read = sharePublic("online", 10, source);
  await expect(read()).rejects.toThrow("offline");
  expect(await read()).toEqual([]);
  expect(await read()).toEqual([5]);
  expect(await read()).toEqual([5]);
  expect(source).toHaveBeenCalledTimes(3);
});
it("isolates store histories by retailer and number and bounds the working set", async () => {
  vi.stubEnv("VERCEL", "0");
  const source = vi.fn(async (s: string, id: string) => (s === "target" ? [] : [s + id]));
  const read = sharePublic("store-history", 90, source, { limit: 2, keepEmpty: true });
  expect(await read("target", "1")).toEqual([]);
  expect(await read("costco", "1")).toEqual(["costco1"]);
  expect(await read("target", "1")).toEqual([]);
  expect(source).toHaveBeenCalledTimes(2);
  await read("costco", "2");
  await read("target", "1");
  expect(source).toHaveBeenCalledTimes(4);
});

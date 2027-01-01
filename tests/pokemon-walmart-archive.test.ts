import fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { archiveCalendar, flushCalendarArchive } from "../poller/walmartArchive";
import type { CalendarSnapshot } from "../src/lib/pokemon/drawings";

const start = Date.parse("2026-12-21T22:01:00Z");
const page: CalendarSnapshot = {
  kind: "drawing", start, ms: 230, status: 200, age: 30, modifiedAt: start - 30000,
  matched: ["walmart-15718673510"], diagnostics: ["active drawings:8", "15718673510:active-matched-schedule:no-cta"],
  boundaries: [start + 3540000], body: Buffer.from("Pokémon\nActive drawings\r\n"),
};
let dir: string, root: string, day: string;

async function rows(hour = "22", date = day) {
  const lines = await fs.readFile(join(date, hour + ".jsonl"), "utf8");
  return lines.trimEnd().split("\n").map((line) => JSON.parse(line));
}

describe("Walmart anonymous calendar archive", () => {
  beforeEach(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), "pokemon-walmart-"));
    root = join(dir, "walmart-calendars");
    day = join(root, "2026-12-21");
    vi.stubEnv("POKEMON_METRICS_DIR", dir);
  });
  afterEach(async () => {
    await flushCalendarArchive();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("records every observation, with one byte-exact gzip per body per UTC day and private files", async () => {
    archiveCalendar(page);
    archiveCalendar({ ...page, kind: "queue", matched: [], start: start + 45000 });
    archiveCalendar({ ...page, start: start + 3600000 });
    archiveCalendar({ ...page, start: start + 86400000 });
    await flushCalendarArchive();
    const records = await rows();
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({
      kind: "drawing", iso: "2026-12-21T22:01:00.000Z", start, ms: 230, status: 200,
      modifiedAt: start - 30000, age: 30, matched: page.matched, diagnostics: page.diagnostics,
      boundaries: page.boundaries, bytes: page.body.length,
    });
    const { file, sha256, compressedBytes } = records[0];
    expect(sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(file).toBe(sha256 + ".html.gz");
    expect(records[1]).toMatchObject({ kind: "queue", file, matched: [], start: start + 45000 });
    expect((await rows("23"))[0].file).toBe(file);
    expect((await fs.readdir(day)).sort()).toEqual(["22.jsonl", "23.jsonl", file].sort());
    for (const folder of [root, day]) expect((await fs.stat(folder)).mode & 0o777).toBe(0o700);
    for (const path of [join(day, file), join(day, "22.jsonl")])
      expect((await fs.stat(path)).mode & 0o777).toBe(0o600);
    for (const date of [day, join(root, "2026-12-22")]) {
      const gz = await fs.readFile(join(date, file));
      expect(gz.length).toBe(compressedBytes);
      expect(gunzipSync(gz)).toEqual(page.body);
    }
  });

  it("preserves blocked, malformed, and empty responses without serializing arbitrary metadata", async () => {
    const bad = { ...page, kind: "queue" as const, matched: [], modifiedAt: NaN, age: null,
      headers: { cookie: "private-value" }, diagnostics: ["body-limit", "Bearer private-value"] };
    const bodies = [Buffer.from("Challenge"), Buffer.from([0, 0xff, 0xcf, 0]), Buffer.alloc(0)];
    archiveCalendar({ ...bad, status: 429, body: bodies[0], error: "blocked" });
    archiveCalendar({ ...bad, status: 200, body: bodies[1], error: "unverified" });
    archiveCalendar({ ...bad, status: 0, body: bodies[2], error: "https://example.test/?secret=private-value" });
    await flushCalendarArchive();
    const records = await rows();
    expect(JSON.stringify(records)).not.toContain("private-value");
    expect(records.map((r) => r.error)).toEqual(["blocked", "unverified", "other"]);
    expect(records[0]).toMatchObject({ status: 429, matched: [], diagnostics: ["body-limit", "other"],
      age: null, modifiedAt: null });
    for (const [i, record] of records.entries())
      expect(gunzipSync(await fs.readFile(join(day, record.file)))).toEqual(bodies[i]);
  });

  it("prunes by UTC day and pressure, leaving unmanaged files alone", async () => {
    const expired = join(root, "2026-09-22");
    const oldest = join(root, "2026-09-23");
    for (const folder of [expired, oldest]) {
      await fs.mkdir(folder, { mode: 0o700, recursive: true });
      await fs.writeFile(join(folder, "01.jsonl"), "{}\n", { mode: 0o600 });
    }
    await fs.writeFile(join(expired, "note"), "unmanaged");
    archiveCalendar(page);
    await flushCalendarArchive();
    expect(await fs.readdir(expired)).toEqual(["note"]);
    expect(await fs.readdir(oldest)).toEqual(["01.jsonl"]);
    // A sparse file exercises the logical quota without allocating half a GiB.
    await fs.truncate(join(oldest, "01.jsonl"), 500 * 1024 ** 2);
    archiveCalendar(page);
    await flushCalendarArchive();
    expect(await fs.readdir(root)).not.toContain("2026-09-23");
    expect(await rows()).toHaveLength(2);
  });

  it("skips safely on low space or a linked path and resumes on the next observation", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const disk = await fs.statfs(dir);
    vi.spyOn(fs, "statfs").mockResolvedValueOnce({ ...disk, bavail: 3 * 1024 ** 3 / disk.bsize });
    archiveCalendar(page);
    await flushCalendarArchive();
    expect(await fs.readdir(root)).toEqual([]);
    await fs.symlink(dir, day);
    archiveCalendar(page);
    await flushCalendarArchive();
    expect(await fs.readdir(dir)).toEqual(["walmart-calendars"]);
    expect(warn).toHaveBeenCalledTimes(2);
    await fs.unlink(day);
    archiveCalendar(page);
    await flushCalendarArchive();
    expect(await rows()).toHaveLength(1);
  });

  it("does nothing without an explicit metrics directory", async () => {
    vi.stubEnv("POKEMON_METRICS_DIR", undefined);
    const mkdir = vi.spyOn(fs, "mkdir");
    archiveCalendar(page);
    await flushCalendarArchive();
    expect(mkdir).not.toHaveBeenCalled();
  });
});

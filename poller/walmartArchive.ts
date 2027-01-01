import { createHash } from "node:crypto";
import { constants, type Stats } from "node:fs";
import fs from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import type { CalendarSnapshot } from "../src/lib/pokemon/drawings";

const compress = promisify(gzip);
const limit = 500 * 1024 ** 2;
const reserve = 3 * 1024 ** 3;
const dayMs = 86_400_000;
const dayPattern = /^\d{4}-\d\d-\d\d$/;
const filePattern = /^(?:[0-9a-f]{64}\.html\.gz(?:\.tmp)?|(?:[01]\d|2[0-3])\.jsonl)$/;

function checkPrivate(stat: Stats, directory: boolean) {
  if (
    stat.uid !== process.getuid?.() ||
    stat.mode & 0o077 ||
    (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)
  ) {
    throw new Error("unsafe calendar archive");
  }
}

async function privateDirectory(path: string) {
  await fs.mkdir(path, { mode: 0o700, recursive: true });
  checkPrivate(await fs.lstat(path), true);
}

// The worker has one writer. Each UTC date owns its gzip files, so pruning a
// date cannot break a reference from a different date. Never follow links.
async function inventory(root: string) {
  const days = [];
  for (const date of (await fs.readdir(root)).filter((name) => dayPattern.test(name)).sort()) {
    const dir = join(root, date);
    checkPrivate(await fs.lstat(dir), true);
    const files = new Map<string, number>();
    let used = 0;
    for (const name of await fs.readdir(dir)) {
      if (!filePattern.test(name)) continue;
      const path = join(dir, name);
      const info = await fs.lstat(path);
      checkPrivate(info, false);
      if (name.endsWith(".tmp")) {
        await fs.unlink(path); // Interrupted before rename. No index entry uses it.
        continue;
      }
      files.set(name, info.size);
      used += Math.max(info.size, info.blocks * 512);
    }
    days.push({ date, dir, files, used });
  }
  return days;
}

function code(value: string) {
  return /^[a-z0-9 _.:,-]{1,160}$/i.test(value) &&
    !/authorization|bearer|cookie|password|secret|api[-_ ]?key|token|[a-z0-9_-]{40}/i.test(value)
    ? value
    : "other";
}

async function write(root: string, snapshot: CalendarSnapshot) {
  const { start, kind, status, ms, age, modifiedAt, body, matched, boundaries, diagnostics, error } = snapshot;
  const iso = new Date(start).toISOString();
  const date = iso.slice(0, 10);
  const first = new Date(start - 89 * dayMs).toISOString().slice(0, 10);
  await privateDirectory(root);
  const days = await inventory(root);
  const sha256 = createHash("sha256").update(body).digest("hex");
  const file = sha256 + ".html.gz";
  const previousSize = days.find((day) => day.date === date)?.files.get(file);
  const packed = previousSize === undefined ? await compress(body, { level: 5 }) : null;
  // Only anonymous public response bytes and specific diagnostic fields.
  // In particular, never copy the request, other headers or an Error object.
  const line =
    JSON.stringify({
      v: 1,
      kind,
      start,
      iso,
      ms,
      status,
      modifiedAt,
      age,
      file,
      sha256,
      bytes: body.byteLength,
      compressedBytes: packed?.length ?? previousSize,
      matched: matched.filter((id) => /^walmart-\d{8,14}$/.test(id)),
      diagnostics: diagnostics.map(code),
      boundaries: boundaries.filter(Number.isFinite),
      error: error && code(error),
    }) + "\n";
  const budget = (packed?.length ?? 0) + Buffer.byteLength(line) + 3 * 4096;
  let used = days.reduce((sum, day) => sum + day.used, 0);
  for (const day of days) {
    if (day.date >= date || (day.date >= first && used + budget <= limit)) break;
    // Remove indexes first so an interrupted prune cannot leave broken links.
    for (const name of [...day.files.keys()].sort((a, b) => Number(a.endsWith(".gz")) - Number(b.endsWith(".gz"))))
      await fs.unlink(join(day.dir, name));
    if (!(await fs.readdir(day.dir)).length) await fs.rmdir(day.dir);
    used -= day.used;
  }
  const disk = await fs.statfs(root);
  if (used + budget > limit || disk.bavail * disk.bsize < reserve + budget) throw new Error("calendar archive full");

  const dir = join(root, date);
  await privateDirectory(dir);
  if (packed) {
    const path = join(dir, file);
    await fs.writeFile(path + ".tmp", packed, { mode: 0o600, flag: "wx" });
    await fs.rename(path + ".tmp", path);
  }
  const flags = constants.O_CREAT | constants.O_APPEND | constants.O_WRONLY | constants.O_NOFOLLOW;
  const index = await fs.open(join(dir, iso.slice(11, 13) + ".jsonl"), flags, 0o600);
  try {
    const stat = await index.stat();
    checkPrivate(stat, false);
    try {
      await index.writeFile(line);
    } catch (error) {
      await index.truncate(stat.size);
      throw error;
    }
  } finally {
    await index.close();
  }
}

let pending = Promise.resolve();
export function archiveCalendar(snapshot: CalendarSnapshot): void {
  const dir = process.env.POKEMON_METRICS_DIR;
  if (!dir) return;
  // Serialize work off the polling path, including the two simultaneous
  // calendars at startup. A failed write must not poison subsequent jobs.
  pending = pending
    .then(() => write(join(dir, "walmart-calendars"), snapshot))
    .catch(() => {
      console.warn("walmart-calendar archive write skipped");
    });
}

export function flushCalendarArchive(): Promise<void> {
  return pending;
}

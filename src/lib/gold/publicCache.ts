import { getCache } from "@vercel/functions";

// Only the public projections use this cache. A cold request after an idle
// interval must wait for one current read, never consume yesterday's snapshot.
type Batch<T> = { at: number; rows: T[] };
export function sharePublic<T, A extends string[]>(
  name: string,
  ttl: number,
  source: (...params: A) => Promise<T[]>,
  options: { limit?: number; keepEmpty?: boolean } = {},
) {
  const { limit = 1, keepEmpty = false } = options;
  const retained = new Map<string, Batch<T>>();
  const pending = new Map<string, Promise<T[]>>();
  function fresh(batch: Batch<T> | undefined | null): batch is Batch<T> {
    const now = Date.now();
    return (
      !!batch &&
      Number.isFinite(batch.at) &&
      batch.at <= now &&
      now - batch.at < ttl * 1000 &&
      Array.isArray(batch.rows)
    );
  }
  function remember(key: string, batch: Batch<T>) {
    if ((keepEmpty || batch.rows.length) && fresh(batch)) {
      if (!retained.has(key) && retained.size >= limit) retained.delete(retained.keys().next().value!);
      retained.set(key, batch);
    }
    return batch.rows;
  }
  async function read(key: string, params: A) {
    let regional: ReturnType<typeof getCache> | undefined;
    if (process.env.VERCEL === "1") {
      try {
        regional = getCache({ namespace: "restockwire-gold-public-v1" });
        const value = (await regional.get(key)) as Batch<T> | null;
        if (fresh(value) && (keepEmpty || value.rows.length)) return remember(key, value);
      } catch {
        regional = undefined;
      }
    }
    const batch = { at: Date.now(), rows: await source(...params) };
    if (regional && (keepEmpty || batch.rows.length) && fresh(batch)) {
      try {
        await regional.set(key, batch, { ttl, name: "gold-" + name });
      } catch {
        // A cache write failure does not invalidate a valid public database read.
      }
    }
    return remember(key, batch);
  }
  return (...params: A): Promise<T[]> => {
    const key = JSON.stringify([name, ...params]);
    const hit = retained.get(key);
    if (fresh(hit)) return Promise.resolve(hit.rows);
    const running = pending.get(key);
    if (running) return running;
    retained.delete(key);
    const task = read(key, params).finally(() => pending.delete(key));
    pending.set(key, task);
    return task;
  };
}

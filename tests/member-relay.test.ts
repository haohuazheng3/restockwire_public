import { describe, expect, it } from "vitest";
import { memberPairs, relayLag, statusQuery, eventsQuery, backfillQuery } from "../poller/memberRelay";
import { targetsFromRules } from "@/lib/stock/fastlane";
import { areaSql, windowsSql, areaFor, reportKey, validReport } from "@/lib/stock/memberReports";
import { STORES, partNumbersFor, storeTimeZone } from "@/lib/apple/catalog";
import { readFileSync } from "node:fs";

describe("subscriber-only relay", () => {
  it("does not create a cross product, or retain removed watch pairs", () => {
    const rules = new Map([["A", ["1", "1", "2"]], ["B", ["2"]]]);
    expect(memberPairs(rules)).toEqual({stores: ["A","A","B"], parts: ["1","2","2"]});
    rules.delete("A");
    expect(memberPairs(rules)).toEqual({stores: ["B"], parts: ["2"]});
    expect(memberPairs(targetsFromRules([], []))).toEqual({ stores: [], parts: [] });
  });
  it("a quiet store and an idle plan are not outages, stopped loops are", () => {
    expect(relayLag(200000, 199500, 199990, null)).toBe(1);
    expect(relayLag(200000, 199500, 199990, 30000)).toBe(170);
    expect(relayLag(200000, 30000, 199990, null)).toBe(170);
    expect(relayLag(200000, 199990, 30000, null)).toBe(170);
  });
  it("has no alert side effects in history hydration or bulk sweeps", () => {
    const source = readFileSync("poller/relay.ts","utf-8");
    const backfill = source.slice(source.indexOf("async function backfillTimeline"), source.indexOf("async function mirrorEvents"));
    expect(backfill).toContain("saveEvents");
    expect(backfill).not.toMatch(/\bnotify\w*\s*\(/);
    expect(source).not.toContain("insert into sweeps");
    expect(source).toContain("targets.get(r.store_number)?.includes(r.part_number)");
    expect(source).toContain("!r.first_seen");
  });
  it("uses only public catalog ids in a private comparison and separates chart and window keys", () => {
    const stores = [STORES[0].storeNumber];
    const parts = partNumbersFor("duo", ["512GB"], [], "us");
    const zone = storeTimeZone(STORES[0]);
    const area = {kind:"area" as const, stores, parts, zone};
    expect(validReport(area)).toBe(true);
    expect(validReport({...area,zone:"Invalid"})).toBe(false);
    expect(validReport({...area,parts:["unknown"]})).toBe(false);
    expect(reportKey(area)).toEqual(reportKey({...area, parts: [...parts].reverse()}));
    expect(reportKey(area)).not.toEqual(reportKey({kind:"windows", stores, parts}));
  });
  it("keeps the regional count separate from nearby timeline dots", () => {
    const stats = areaFor([["a",2,120,3],["b",2,123,2],["b",3,125,1]],["a"]);
    expect(stats.pattern.total).toBe(6);
    expect(stats.pattern.byHour[2]).toBe(6);
    expect(stats.pattern.byWeekday[2]).toBe(5);
    expect(stats.slots).toEqual([{store:"b",slot:8,drops:2,mins:124}]);
  });
});

interface Lite {
  exec(sql: string): Promise<unknown>;
  query(sql: string, values: unknown[]): Promise<{ rows: Record<string,unknown>[] }>;
  close(): Promise<void>;
}
const library = "@electric-sql/pglite";
const lite = await import(/* @vite-ignore */ library).then((m: { PGlite: new () => Lite }) => new m.PGlite(), () => null);
it.skipIf(!lite)("reads only intended pairs in PostgreSQL, advances the watermark with no matches, and backfills selected history", async () => {
  const pg = lite!;
  try {
    await pg.exec(`
      create table store_sku_status (store_number text,part_number text,status text,quote text,since timestamptz,
        last_checked_at timestamptz,last_changed_at timestamptz,last_available_at timestamptz,
        pending_status text,pending_since timestamptz,pending_seen int);
      insert into store_sku_status(store_number,part_number) values ('A','1'),('A','2'),('B','1'),('B','2');
      create table availability_events(id bigint primary key,store_number text,part_number text,kind text,quote text,at timestamptz,sweep_id text,first_seen bool,seen_until timestamptz);
      insert into availability_events(id,store_number,part_number,at) values
        (1,'A','1',now()-interval '45 days'), (2,'A','1',now()-interval '3 days'),
        (3,'A','1',now()), (4,'C','1',now()), (5,'A','retired',now());
    `);
    const status = await pg.query(statusQuery, [["A","B"],["1","2"]]);
    expect(status.rows.map(r => [r.store_number,r.part_number])).toEqual([["A","1"],["B","2"]]);
    expect((await pg.query(statusQuery, [[],[]])).rows).toEqual([]);
    expect((await pg.query(eventsQuery, [2,["A"],["1"]])).rows).toMatchObject([{newest: 5, id: 3}]);
    expect((await pg.query(eventsQuery, [2,[],["1"]])).rows).toMatchObject([{newest: 5, id: null}]);
    expect((await pg.query(backfillQuery, [["A"],5,["1"]])).rows.map(r=>r.id)).toEqual([2,3]);
    await pg.exec(`
      delete from availability_events where id=5;
      insert into availability_events(id,store_number,part_number,kind,first_seen,at)
      values (5,'A','1','restock',false,current_date-interval '1 day'+interval '3 hours'),
        (6,'A','1','sellout',false,current_date-interval '1 day'+interval '3 hours 2 minutes'),
        (7,'A','2','restock',false,current_date-interval '1 day'+interval '3 hours 4 minutes'),
        (8,'C','1','restock',false,now()), (9,'A','1','restock',true,now());
    `);
    expect((await pg.query(areaSql, [["A"],["1","2"],"UTC"])).rows)
      .toMatchObject([{store:"A",minute:180,drops:2}]);
    const windows = (await pg.query(windowsSql,[["A"],["1"]])).rows;
    expect(windows).toHaveLength(1);
    expect(Number(windows[0].end_ms)-Number(windows[0].start_ms)).toBe(120000);
  } finally { await pg.close(); }
}, 15000);

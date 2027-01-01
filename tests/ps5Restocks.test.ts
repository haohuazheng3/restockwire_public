// Local restocks: the list off the public record, the sentences built from it, and the pages that carry them.
import { strict as check } from "node:assert";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import Page, { generateMetadata } from "../src/app/ps5/[[...parts]]/page";
import { consoles, item, models, sellers } from "../src/lib/ps5/catalog";
import { geoIndex, regions, restockPath, stateOf, storePath, townPath } from "../src/lib/ps5/directory";
import { allPages, crumbs, pageFor } from "../src/lib/ps5/pages";
import { historyPath, historyRoot } from "../src/lib/ps5/paths";
import { locationName, places } from "../src/lib/ps5/places";
import { allQuestions, recordFacts, recordSubject } from "../src/lib/ps5/record";
import { answer, report } from "../src/lib/ps5/report";
import { type LocalRestock, BLOCKS, hitsOf, restockLines, shapeOf, sinceOf, areaOf } from "../src/lib/ps5/restocks";
import { pageDescription, schema } from "../src/lib/ps5/seo";
import type { Snapshot } from "../src/lib/ps5/snapshot";

const state = vi.hoisted(() => ({ restocks: [] as [string, string, number][] }));
vi.mock("@/lib/ps5/snapshot", () => ({
  snapshot: (_place?: unknown, local = false) => ({
    at: 1798700000000,
    current: new Map(),
    past: [],
    localFinds: [],
    ...(local ? { restocks: state.restocks } : {}),
  }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  usePathname: () => "/ps5",
  notFound: () => {
    throw Error("404");
  },
}));

const mn = places.filter((p) => p.shop === "target" && p.state === "MN" && p.pickup);
const [a, b, c] = mn;
const key = (m: (typeof models)[number]) => item("target", m).key;
// 2026-12-28 11:10 UTC is 5:10 AM in Minnesota and 6:10 AM Eastern.
const at = Date.UTC(2026, 11, 28, 11, 10);
const hour = 3600000;
const sample: LocalRestock[] = [
  [key("pro"), a.id, at],
  [key("disc"), a.id, at + 24 * hour],
  [key("disc"), b.id, at + 30 * 60000],
  [key("digital"), b.id, at - 24 * hour],
  [key("pro"), c.id, at + 5 * hour],
  [key("pro"), c.id, at + 25 * hour + 20 * 60000],
];
const snap = (restocks?: LocalRestock[]): Snapshot => ({
  at: 1798700000000,
  current: new Map(),
  past: [],
  localFinds: [],
  restocks,
});
const props = (path: string) => ({ params: Promise.resolve({ parts: path.split("/").slice(2) }) });

it("counts a restock once, keeps the selection and says nothing from too few", () => {
  const all = hitsOf(sample, () => true);
  expect(all).toHaveLength(6);
  expect(all[0].at).toBeGreaterThan(all[5].at);
  // An unknown offer, an unknown store and a row without a time are dropped.
  expect(
    hitsOf(
      [
        ["nope:1", a.id, at],
        [key("pro"), "no-such-store", at],
        [key("pro"), a.id, NaN],
      ],
      () => true,
    ),
  ).toEqual([]);
  expect(hitsOf(sample, (o) => o.model === "pro")).toHaveLength(3);
  expect(sinceOf(sample)).toBe(at - 24 * hour);
  expect(sinceOf([])).toBeUndefined();

  const shape = shapeOf(all);
  expect(shape.n).toBe(6);
  expect(shape.byBlock.reduce((x, y) => x + y, 0)).toBe(6);
  // Store time: 5:10, 5:40, 5:10 (a day later, a day earlier) and 6:30 AM fall in 4–8 AM; 10:10 AM in 8 AM–12 PM.
  expect(BLOCKS[shape.peak!]).toBe("4–8 AM");
  expect(shape.byBlock[1]).toBe(5);
  expect(shape.stores.map((t) => t.n)).toEqual([2, 2, 2]);
  expect(shape.byModel.map((x) => [x.m, x.n, x.stores])).toEqual([
    ["disc", 2, 2],
    ["digital", 1, 1],
    ["pro", 3, 2],
  ]);
  // A restock carries no end and no length: the record holds when it was first seen.
  expect(Object.keys(shape)).not.toContain("ended");
  expect(all.every((h) => !("end" in h))).toBe(true);

  const few = shapeOf(all.slice(0, 4));
  expect(few.peak).toBeNull();
});

it("writes dated sentences for a state, a store and a place with nothing on record", () => {
  const minnesota = regions.find((g) => g.code === "MN")!;
  const page = pageFor(restockPath(minnesota))!;
  expect(page.kind).toBe("history");
  expect(page.geo).toBe(minnesota);
  const r = report(page, snap(sample));
  expect(r.restocks).toHaveLength(6);
  const l = r.lines!;
  expect(l.none).toBe(false);
  expect(l.count).toBe(
    "Since Dec 27, 2026, RestockWire has recorded 6 PS5 pickup restocks at 3 of " +
      mn.length +
      " Target stores in Minnesota.",
  );
  expect(l.latest).toBe("The latest was the PS5 Pro at " + locationName(c) + " on Dec 29, 2026, 7:30 AM ET.");
  expect(l.timing).toBe(
    "5 of 6 were first seen between 4 AM and 8 AM local store time, the busiest part of the day on record.",
  );
  expect(l.consoles).toBe("By console: PS5 Slim Disc 2, PS5 Slim Digital 1, and PS5 Pro 3.");
  expect(recordFacts(r)).toEqual([l.count, l.latest, l.timing, l.consoles, l.top]);
  // No sentence states a length or a time by which stock was gone.
  expect(recordFacts(r).join(" ")).not.toMatch(/gone within|no longer available|with an end|hours?\b/);
  expect(recordSubject(r)).toBe("PS5 restocks in Minnesota");
  expect(answer(r)).toBe([l.count, l.timing, l.latest, "Check current availability separately."].join(" "));
  const asked = allQuestions(r);
  expect(asked.map(([q]) => q)).toEqual([
    "What time of day do PS5 restocks show up in Minnesota?",
    "Which stores in Minnesota restocked most recently?",
    "How long does a PS5 restock last in Minnesota?",
    "Does this show every unit a store received?",
    "Can I predict the next restock from these times?",
    // The earlier reports of the state's stores, apart from the record (src/lib/ps5/reportArchive.ts).
    "What do earlier reports show for PS5 in stores in Minnesota?",
  ]);
  expect(asked[0][1]).toContain(l.timing!);
  expect(asked[2][1]).toBe(
    "The record gives when each restock was first seen, not how long stock stayed on the shelf. A store can sell out between readings, so treat any restock as short-lived.",
  );
  const graph = (schema(r) as { "@graph": { "@type": string; size?: string; numberOfItems?: number }[] })["@graph"];
  expect(graph.find((g) => g["@type"] === "Dataset")?.size).toBe("6 restocks");
  expect(graph.find((g) => g["@type"] === "ItemList")?.numberOfItems).toBe(3);

  // One console in the state.
  const pro = report(pageFor(minnesota.path + "/" + consoles.pro.slug)!, snap(sample));
  expect(pro.restocks).toHaveLength(3);
  expect(pro.lines!.count).toContain("3 " + "PS5 Pro");
  expect(pro.lines!.consoles).toBeUndefined();

  // A store's own page: its own restocks and the way to the state's record.
  const store = report(pageFor(storePath(c))!, snap(sample));
  expect(store.restocks).toHaveLength(2);
  expect(store.lines!.count).toBe(
    "Since Dec 27, 2026, RestockWire has recorded 2 PS5 pickup restocks at " + locationName(c) + ".",
  );
  expect(store.lines!.latest).toBe("The latest was the PS5 Pro on Dec 29, 2026, 7:30 AM ET.");
  expect(recordFacts(store)).toEqual([store.lines!.count, store.lines!.latest]);
  expect(allQuestions(store).at(-1)![0]).toBe("When did " + locationName(c) + " last restock the PS5?");
  expect(stateOf(store.p.geo!)).toBe(minnesota);
  expect(geoIndex.get(townPath(c))).toBeDefined();

  // Nothing on record there: one sentence, no list, and the lead says so without claiming every store was sold out.
  const iowa = regions.find((g) => g.code === "IA")!;
  const none = report(pageFor(restockPath(iowa))!, snap(sample));
  expect(none.lines!.none).toBe(true);
  expect(none.lines!.count).toMatch(/^Since Dec 27, 2026, no PS5 restock has been recorded at the \d+ Target stores/);
  expect(recordFacts(none)).toEqual([]);
  expect(answer(none)).toContain("No restock on record does not mean every store stayed sold out.");
  // No list at all (the read failed, or the record is empty): no date is made up.
  const blank = report(pageFor(restockPath(iowa))!, snap());
  expect(blank.lines).toBeUndefined();
  expect(answer(blank)).toContain("A restock is listed here when a store in Iowa");
  expect(restockLines([], undefined, areaOf(iowa, iowa.sites))).toBeUndefined();
});

it("has a restock page for every state and a history page for every console at every retailer", async () => {
  const paths = new Set([...allPages()].map((p) => p.path));
  for (const g of regions) {
    const p = pageFor(restockPath(g))!;
    check(p && paths.has(p.path), g.name);
    expect(p.title.length).toBeLessThanOrEqual(70);
    expect(pageDescription(p).length).toBeLessThanOrEqual(165);
    expect(crumbs(p).map((x) => x.name)).toEqual(["RestockWire", "PS5", "United States", "Restock history", g.name]);
  }
  for (const m of models)
    for (const s of sellers) {
      const p = pageFor(historyPath(m, s))!;
      check(p && paths.has(p.path), m + " " + s);
      expect(p.model).toBe(m);
      expect(p.seller).toBe(s);
      expect(crumbs(p).at(-1)!.href).toBe(p.path);
    }

  state.restocks = sample;
  const minnesota = regions.find((g) => g.code === "MN")!;
  const html = renderToStaticMarkup(await Page(props(restockPath(minnesota))));
  for (const text of [
    "When do stores in Minnesota restock the PS5?",
    "On record · PS5 restocks in Minnesota",
    "When restocks were first seen",
    "Stores with a restock on record",
    "Restocks by console",
    "Restocks by state",
    '"@type":"Dataset"',
    'href="' + storePath(a) + '"',
    'href="' + minnesota.path + '"',
  ])
    check(html.includes(text), text);
  expect((await generateMetadata(props(restockPath(minnesota)))).alternates?.canonical).toContain(
    restockPath(minnesota),
  );
  // The store page links to the record of its state.
  const store = renderToStaticMarkup(await Page(props(storePath(c))));
  check(store.includes("On record · PS5 restocks at Target "));
  check(store.includes('href="' + restockPath(minnesota) + '"'));
  // The history index lists the states.
  const index = renderToStaticMarkup(await Page(props(historyRoot)));
  check(index.includes('href="' + restockPath(minnesota) + '"'));
  // A state with nothing on record: no list, no chart.
  const iowa = renderToStaticMarkup(await Page(props(restockPath(regions.find((g) => g.code === "IA")!))));
  check(!iowa.includes("On record ·") && !iowa.includes("ps-clock"));
  state.restocks = [];
});

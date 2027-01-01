import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { warehouses } from "@/lib/pokemon/costcoDirectory";
import { warehouseNeighbors, warehouseZip } from "@/lib/pokemon/warehouseNeighbors";
import points from "@/lib/pokemon/warehouseZips.json";

const site = (id: string) => warehouses.find((w) => w.id === id)!;
const list = (id: string) => warehouseNeighbors(site(id)).map(({ site, miles }) => [site.id, miles]);

describe("Costco location comparisons", () => {
  it("maps only official state and site pairs and preserves leading zeroes", () => {
    expect(warehouseZip(site("454"))).toEqual("92618");
    expect(warehouseZip({ ...site("454"), state: "NV" })).toBeUndefined();
    expect(warehouseZip(site("363"))).toBe("00959");
    expect(warehouseZip(site("318"))).toBe("11232");
    expect(warehouseZip(site("214"))).toBe("20705");
    expect(warehouseZip(site("1700"))).toBeUndefined();
    expect(warehouseZip(site("1097"))).toBe("75033");
    expect(warehouseZip(site("1696"))).toBe("97703");

    const keys = new Set(warehouses.map((w) => w.state + ":" + w.id));
    const noCentroid: string[] = [];
    const shards = new Map<string, Record<string, number[]>>();
    for (const [key, place] of Object.entries(points)) {
      assert(keys.has(key), key);
      assert(/^\d{5}$/.test(place.zip), key);
      const prefix = place.zip.slice(0, 3);
      if (!shards.has(prefix)) shards.set(prefix, JSON.parse(readFileSync("public/zip/" + prefix + ".json", "utf8")));
      const position = shards.get(prefix)![place.zip];
      if ("lat" in place && "lng" in place) assert.deepEqual(position, [place.lat, place.lng]);
      else {
        noCentroid.push(key);
        assert.equal(position, undefined);
      }
    }
    expect(noCentroid.sort()).toEqual(["OR:1696", "TX:1097"]);
    expect(Object.keys(points)).toHaveLength(654);
  });

  it("prioritizes the same city, then ranks by straight-line ZIP distance even across state lines", () => {
    expect(list("454")).toEqual([
      ["122", 6],
      ["1001", 6],
      ["28", 10],
    ]);
    expect(list("580")).toEqual([
      ["1107", 5],
      ["380", 11],
      ["1153", 7],
    ]);
    expect(list("1120")).toEqual([
      ["233", 6],
      ["1078", 7],
      ["1124", 9],
    ]);
  });

  it("does not invent distance for shared ZIPs, missing centroids or unknown ZIPs", () => {
    expect(list("363")[0]).toEqual(["364", null]);
    expect(list("1699")).toEqual([
      ["10", null],
      ["63", null],
      ["1661", null],
    ]);
    expect(list("1097")).toEqual([]);
    expect(list("1696")).toEqual([]);
    expect(list("107")).toEqual([]);
    expect(list("119")).toEqual([]); // Maui has no other locations, Oahu is a different island.
    expect(list("120")).toHaveLength(3);
  });

  it("never recommends the current location, an unrelated showroom or over three locations", () => {
    for (const current of warehouses) {
      const nearby = warehouseNeighbors(current);
      assert(nearby.length <= 3);
      assert.equal(new Set(nearby.map((n) => n.site.id)).size, nearby.length);
      for (const { site: other, miles } of nearby) {
        assert.notEqual(other.id, current.id);
        assert.notEqual(other.type, "Home showroom");
        if (miles === null) assert.equal(current.cityPath, other.cityPath);
        else assert(miles > 0 && miles <= 100);
      }
    }
  });
});

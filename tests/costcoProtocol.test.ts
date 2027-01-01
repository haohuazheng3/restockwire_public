import { describe, expect, it } from "vitest";
import {
  directoryRequest,
  isChallenge,
  onlineRequest,
  parseDirectory,
  parseOnline,
  parseQueue,
  parseWarehouse,
  queueRequest,
  warehouseRequest,
} from "../poller/costcoProtocol";

const sku = "2007495";
const control = "1511996";
const batch = [sku, control];

describe("Costco direct request contracts", () => {
  it("queries the single online SKU and only the selected physical fulfillment center", () => {
    const online = onlineRequest(sku, "test-id");
    expect(online.url).toBe(
      "https://www.costco.com/AjaxSCInventoryUpdate?itemNumber=2007495&warehouseNo=847&clientId=test-id",
    );
    expect(online.init.method).toBe("GET");
    const store = warehouseRequest("1", batch, "test-client");
    expect(store.url).toBe("https://ecom-api.costco.com/ebusiness/inventory/v1/inventorylevels/availability/batch");
    expect(store.init.method).toBe("POST");
    expect(store.init.headers).toMatchObject({
      "client-identifier": "test-client",
      "content-type": "application/json",
      "costco.env": "PROD",
      "costco.service": "restInventory",
    });
    expect(JSON.parse(String(store.init.body))).toEqual({
      selectedWarehouse: "1-wh",
      distributionCenters: ["1-wh"],
      itemNumbers: batch,
    });
    expect(queueRequest().url).toBe(
      "https://assets.queue-it.net/costco/integrationconfig/javascript/queueclientConfig.js",
    );
    expect(directoryRequest().url).toBe("https://www.costco.com/sitemap_lw_l_001.xml");
    for (const req of [online, store, queueRequest(), directoryRequest()]) expect(req.init.redirect).toBe("manual");
  });

  it("rejects malformed identifiers, duplicate SKUs and invalid batches", () => {
    expect(() => onlineRequest("1&itemNumber=2", "test")).toThrow();
    expect(() => onlineRequest(sku, "")).toThrow();
    expect(() => warehouseRequest("1-wh", batch, "test")).toThrow();
    expect(() => warehouseRequest("1", batch, "x\nReferer: abc")).toThrow();
    for (const ids of [[], [sku, sku], Array.from({ length: 51 }, (_, n) => String(n + 1))])
      expect(() => warehouseRequest("1", ids, "test")).toThrow();
  });

  it.each([
    "<title>Are you a robot?</title>",
    "Verify you are human",
    "Access Denied",
    "captcha",
    "KPSDK.script",
    "Kasada",
  ])("identifies a block on a successful HTTP response containing %s", (body) => expect(isChallenge(body)).toBe(true));
  it("does not label routine responses a challenge", () => {
    expect(isChallenge('{"errorParam":{"Reason":"No Data Found"}}')).toBe(false);
    expect(isChallenge('QueueIt.Javascript.PageEventIntegration.init({"integrations":[]});')).toBe(false);
  });
});

describe("online availability", () => {
  const read = (changes: object) =>
    parseOnline(
      JSON.stringify({
        isAvailable: false,
        inventoryFlag: "0",
        itemNumber: sku,
        errorParam: {},
        ...changes,
      }),
      sku,
    );
  it("uses the explicit boolean, never a flag value, message or missing field", () => {
    expect(read({})).toBe("unavailable");
    expect(read({ isAvailable: true, itemNumber: Number(sku) })).toBe("available");
    expect(read({ isAvailable: "false" })).toBe("unknown");
    expect(read({ isAvailable: undefined })).toBe("unknown");
    expect(read({ itemNumber: undefined })).toBe("unknown");
    expect(read({ inventoryFlag: undefined })).toBe("unknown");
    expect(read({ errorParam: undefined })).toBe("unknown");
    expect(parseOnline('{"errorParam":{"Reason":"No Data Found"}}', sku)).toBe("invalid");
    expect(read({ isAvailable: true, errorParam: { Reason: "service error" } })).toBe("unknown");
    expect(read({ errorParam: { Reason: "No Data Found" } })).toBe("invalid");
  });
  it("rejects unrelated inventory and malformed bodies", () => {
    expect(() => read({ itemNumber: control })).toThrow();
    expect(() => parseOnline("[]", sku)).toThrow();
    expect(() => parseOnline("<html>not inventory</html>", sku)).toThrow();
  });
});

describe("warehouse inventory", () => {
  const item = (itemNumber: string, availability: string, fulfillmentCenter = "1-wh") => ({
    itemNumber,
    programTypes: {
      inWarehouse: { fulfillmentCenter, availability },
      siteControlledInventory: { fulfillmentCenter: "283-wm", availability: "INSTOCK" },
    },
  });
  const read = (...items: unknown[]) => parseWarehouse(JSON.stringify(items), "1", batch);
  it.each(["INSTOCK", "LOWSTOCK", "NOSTOCK"])("preserves %s, matching by SKU rather than position", (state) => {
    const data = read(item(control, "INSTOCK"), item(sku, state));
    expect(data.get(sku)).toBe(state);
    expect(data.get(control)).toBe("INSTOCK");
  });
  it("keeps absent and unsupported records unknown regardless of online inventory", () => {
    expect(read().get(sku)).toBe("unknown");
    expect(read(item(control, "INSTOCK")).get(sku)).toBe("unknown");
    expect(read(item(sku, "OTHER")).get(sku)).toBe("unknown");
    const missing = { itemNumber: sku, programTypes: { siteControlledInventory: { availability: "INSTOCK" } } };
    const data = read(missing, item(control, "LOWSTOCK"));
    expect(data.get(sku)).toBe("unknown");
    expect(data.get(control)).toBe("LOWSTOCK");
  });
  it("rejects conflicting stores and unexpected items", () => {
    expect(() => read(item(sku, "INSTOCK", "2-wh"))).toThrow();
    expect(() => read(item("99", "INSTOCK"))).toThrow();
    expect(() => read(item(sku, "INSTOCK"), item(sku, "NOSTOCK"))).toThrow();
    expect(() => parseWarehouse("{}", "1", batch)).toThrow();
  });
});

describe("queue watch", () => {
  it("hashes the complete body and counts the literal list without executing the script", () => {
    const js = 'throw new Error("do not run"); var cfg={"integrations": []};';
    expect(parseQueue(js).count).toBe(0);
    expect(parseQueue(js).hash).toMatch(/^[0-9a-f]{64}$/);
    expect(parseQueue(js).hash).not.toBe(parseQueue(js + " ").hash);
    const body =
      "const cfg = " + JSON.stringify({ integrations: [{ rules: ["[", '"]', "]"] }, { other: true }] }) + ";";
    expect(parseQueue(body).count).toBe(2);
  });
  it("ignores punctuation, escaped quotes and square brackets in integration strings", () => {
    const body = "window.QueueIt = " + JSON.stringify({ integrations: [{ name: 'city, "warehouse" [1-2]' }] }) + ";";
    expect(parseQueue(body).count).toBe(1);
  });
  it.each([
    "",
    "<html/>",
    '{"integrations":{} }',
    '{"integrations":[',
    '{"integrations":[alert(0)]}',
    '{"integrations":[],"integrations":[]}',
  ])("treats unexpected queue content as a parser failure", (js) => expect(() => parseQueue(js)).toThrow());
});

describe("Costco directory", () => {
  const urls = (...paths: string[]) =>
    '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    paths.map((p) => "<url><loc>https://www.costco." + p + "</loc></url>").join("") +
    "</urlset>";
  const seattle = "com/warehouse-locations/seattle-wa-1.html";
  const irvine = "com/warehouse-locations/irvine-ca-454.html";
  it("keeps US locations, deduplicates warehouses and sorts by numeric id", () => {
    const result = parseDirectory(
      urls(
        irvine,
        seattle,
        seattle,
        "com/warehouse-locations/san-juan-pr-335.html",
        "ca/warehouse-locations/irvine-ca-454.html",
        "com/warehouse-locations/toronto-on-38.html",
        "com/warehouse-locations/seattle-wa-24.html?id=2",
        "com/warehouse-locations/irvine-ca.html",
        "com/p/-/4201046749",
      ),
    );
    expect(result.map(({ id, state }) => [id, state])).toEqual([
      ["1", "WA"],
      ["335", "PR"],
      ["454", "CA"],
    ]);
    expect(result[2].url).toBe("https://www.costco." + irvine);
  });
  it("keeps a full directory when handling long multi-word city slugs and punctuation", () => {
    const records = Array.from(
      { length: 660 },
      (_, i) => "com/warehouse-locations/san-juan%2C-pr-" + (i + 1) + ".html",
    );
    expect(parseDirectory(urls(...records))).toHaveLength(660);
  });
  it("rejects invalid, truncated or contradictory directories", () => {
    expect(() => parseDirectory(urls())).toThrow();
    expect(() => parseDirectory(urls(seattle).slice(0, -1))).toThrow();
    expect(() => parseDirectory(urls(seattle, "com/warehouse-locations/irvine-ca-1.html"))).toThrow();
  });
});

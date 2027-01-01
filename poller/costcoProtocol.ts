import { createHash } from "node:crypto";

type RequestSpec = { url: string; init: RequestInit };
export type OnlineAvailability = "available" | "unavailable" | "invalid" | "unknown";
export type WarehouseAvailability = "INSTOCK" | "LOWSTOCK" | "NOSTOCK" | "unknown";
export type Warehouse = { id: string; state: string; url: string };

const agent = "RestockWire/1.0 (+https://restockwire.com)";

// No client identifier can be forwarded to a redirected host. The caller logs
// status and response headers, never the full request URL or request headers.
function get(url: string): RequestSpec {
  return { url, init: { method: "GET", redirect: "manual", headers: { "user-agent": agent } } };
}

function numeric(id: string) {
  if (!/^[1-9]\d{0,11}$/.test(id)) throw new Error("invalid Costco number");
  return id;
}

function client(id: string) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("invalid Costco client configuration");
  return id;
}

export function onlineRequest(sku: string, clientId: string): RequestSpec {
  const url = new URL("https://www.costco.com/AjaxSCInventoryUpdate");
  url.search = new URLSearchParams({
    itemNumber: numeric(sku),
    warehouseNo: "847",
    clientId: client(clientId),
  }).toString();
  return { url: url.href, init: { method: "GET", redirect: "manual" } };
}

export function warehouseRequest(warehouse: string, skus: readonly string[], clientId: string): RequestSpec {
  if (!skus.length || skus.length > 50 || new Set(skus).size !== skus.length) throw new Error("invalid Costco batch");
  const selectedWarehouse = numeric(warehouse) + "-wh";
  return {
    url: "https://ecom-api.costco.com/ebusiness/inventory/v1/inventorylevels/availability/batch",
    init: {
      method: "POST",
      redirect: "manual",
      headers: {
        "user-agent": agent,
        "content-type": "application/json",
        "client-identifier": client(clientId),
        "costco.env": "PROD",
        "costco.service": "restInventory",
      },
      body: JSON.stringify({
        distributionCenters: [selectedWarehouse],
        itemNumbers: skus.map(numeric),
        selectedWarehouse,
      }),
    },
  };
}

export function queueRequest() {
  return get("https://assets.queue-it.net/costco/integrationconfig/javascript/queueclientConfig.js");
}

export function directoryRequest() {
  return get("https://www.costco.com/sitemap_lw_l_001.xml");
}

export function isChallenge(body: string) {
  return /captcha|kasada|kpsdk|access denied|verify (?:that )?you(?: are|'re) (?:a )?human|are you (?:a )?robot|not a robot|robot (?:check|verification)|bot (?:check|detection|verification|challenge)|prove you(?: are|'re) human|human verification|unusual traffic|checking your browser|challenge-platform|just a moment|press (?:and|&) hold/i.test(
    body,
  );
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function sameId(actual: unknown, expected: string) {
  return (
    actual === expected || (typeof actual === "number" && Number.isSafeInteger(actual) && String(actual) === expected)
  );
}

export function parseOnline(body: string, sku: string): OnlineAvailability {
  const item: unknown = JSON.parse(body);
  if (!object(item)) throw new Error("invalid Costco online response");
  if (item.itemNumber != null && !sameId(item.itemNumber, sku)) throw new Error("Costco item mismatch");
  if (
    object(item.errorParam) &&
    typeof item.errorParam.Reason === "string" &&
    item.errorParam.Reason.trim().toLowerCase() === "no data found"
  )
    return "invalid";
  if (
    !sameId(item.itemNumber, sku) ||
    typeof item.isAvailable !== "boolean" ||
    typeof item.inventoryFlag !== "string" ||
    !item.inventoryFlag.trim() ||
    !object(item.errorParam) ||
    Object.keys(item.errorParam).length ||
    item.error ||
    item.errors
  )
    return "unknown";
  return item.isAvailable ? "available" : "unavailable";
}

export function parseWarehouse(
  body: string,
  warehouse: string,
  skus: readonly string[],
): Map<string, WarehouseAvailability> {
  const items: unknown = JSON.parse(body);
  if (!Array.isArray(items)) throw new Error("invalid Costco warehouse response");
  const result = new Map<string, WarehouseAvailability>(skus.map((sku) => [sku, "unknown"]));
  const seen = new Set<string>();
  for (const row of items) {
    if (!object(row)) throw new Error("invalid Costco warehouse row");
    const sku = skus.find((id) => sameId(row.itemNumber, id));
    if (!sku || seen.has(sku)) throw new Error("unexpected or duplicate Costco item");
    seen.add(sku);
    // siteControlledInventory refers to a different fulfillment program.
    const local = object(row.programTypes) ? row.programTypes.inWarehouse : undefined;
    if (!object(local) || row.error || row.errors || local.fulfillmentCenter == null) continue;
    if (local.fulfillmentCenter !== warehouse + "-wh") throw new Error("Costco warehouse mismatch");
    const state = local.availability;
    if (state === "INSTOCK" || state === "LOWSTOCK" || state === "NOSTOCK") result.set(sku, state);
  }
  return result;
}

// Queue-it ships a script, not a JSON document. Read the literal array as
// inert data only, allowing nested arrays and brackets inside quoted strings.
export function parseQueue(body: string): { hash: string; count: number } {
  const pattern = /"integrations"\s*:\s*(?=\[)/g;
  const match = pattern.exec(body);
  if (!match || pattern.test(body)) throw new Error("unexpected Queue-it configuration");
  const start = match.index + match[0].length;
  let depth = 0,
    quoted = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (quoted && c === "\\") i++;
    else if (c === '"') quoted = !quoted;
    else if (!quoted && c === "[") depth++;
    else if (!quoted && c === "]" && --depth === 0) {
      const entries: unknown = JSON.parse(body.slice(start, i + 1));
      if (!Array.isArray(entries)) break;
      return { hash: createHash("sha256").update(body).digest("hex"), count: entries.length };
    }
  }
  throw new Error("incomplete Queue-it configuration");
}

// The US sitemap also covers DC and Puerto Rico. Ignore other countries,
// unrelated pages and third-party URLs, and never fetch a warehouse page.
const us = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY".split(
    " ",
  ),
);

export function parseDirectory(body: string): Warehouse[] {
  if (!/^\s*(?:<\?xml[^>]*>\s*)?<urlset\b/.test(body) || !body.trimEnd().endsWith("</urlset>"))
    throw new Error("invalid Costco directory");
  const stores = new Map<string, Warehouse>();
  for (const [, raw] of body.matchAll(/<loc>([^<]{1,2048})<\/loc>/g)) {
    const url = raw.trim();
    const m = /^https:\/\/www\.costco\.com\/warehouse-locations\/[^/?#\s]+-([a-z]{2})-([1-9]\d{0,5})\.html$/i.exec(url);
    if (!m) continue;
    const state = m[1].toUpperCase(),
      id = m[2];
    if (!us.has(state)) continue;
    if (stores.has(id) && stores.get(id)?.state !== state) throw new Error("conflicting Costco warehouse identifiers");
    stores.set(id, { id, state, url });
  }
  if (!stores.size) throw new Error("empty Costco directory");
  return [...stores.values()].sort((a, b) => Number(a.id) - Number(b.id));
}

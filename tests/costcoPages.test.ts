import { publicNow } from "@/lib/pokemon/publicCycle";
import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { expect, it, vi } from "vitest";
import Page, { generateMetadata } from "@/app/pokemon/[[...parts]]/page";
import { base } from "@/lib/pokemon/catalog";
import { bundles, costcoRoot, methods, warehouses } from "@/lib/pokemon/costcoDirectory";
import type { Stock } from "@/lib/pokemon/signals";

const { stock, local } = vi.hoisted(() => ({ stock: new Map<string, Stock>(), local: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  notFound: () => {
    throw new Error("404");
  },
}));
vi.mock("@/components/ui/PendingLink", () => ({
  PendingLink: ({ href, children }: { href: string; children: string }) => createElement("a", { href }, children),
}));
vi.mock(import("@/lib/pokemon/publicRead"), async original => ({
  ...(await original()), inventory: async () => stock, warehouseReadings: local,
}));

const irvine = warehouses.find((w) => w.id === "454")!;
const input = (path: string) => ({ params: Promise.resolve({ parts: path.slice("/pokemon/".length).split("/") }) });
async function html(path: string) {
  const el = await Page(input(path));
  const stream = await renderToReadableStream(el);
  await stream.allReady;
  const result = await new Response(stream).text();
  const meta = await generateMetadata(input(path));
  expect(meta.alternates?.canonical).toEqual(base + path);
  expect(result).toContain('"@type":"BreadcrumbList"');
  expect(result).toContain("5+ min delay");
  expect(result).not.toMatch(/1511996|2022357|retry_after|success rate|operator_mail|application error/i);
  return result;
}
it("keeps checkout, the waiting room and a fresh warehouse answer independent in server HTML", async () => {
  const l = bundles.find((b) => b.sku === "2007495")!;
  stock.set(l.key, {
    listing: l.key,
    state: "unavailable",
    candidate: "unavailable",
    checked_at: new Date(publicNow()),
    price: null,
    last_restock: null,
    streak: 2,
  });
  local.mockResolvedValue(new Map([["454", { status: "LOWSTOCK", checkedAt: new Date(publicNow()).toISOString() }]]));
  const path = irvine.path;
  const instore = await html(path + "/in-store/2007495");
  expect(instore).toContain("Low stock");
  expect(instore).toContain("At the last check (5+ min ago)");
  expect(instore).toContain("Out of stock online");
  expect(instore).toContain("Set online alert");
  expect(instore).toContain("Set nearby alert");
  expect(instore).toContain("near=1&amp;step=2");
  expect(instore).toContain("Queue alerts require manual verification");
  expect(instore).toContain(irvine.url);
  expect(instore).toContain('"@type":"FAQPage"');
  const queue = await html(path + "/queue/2007495");
  expect(queue).toContain("Tracking queue");
  expect(queue).not.toContain("unconfirmed");
  expect(queue).not.toContain("Queue open");
  expect(await html(path + "/in-store/2007501")).toContain("Not tracked in stores");
  expect(await html(path + "/in-store/2007501")).not.toContain("Set nearby alert");
  stock.clear();
  const stale = await html(path + "/online/2007495");
  expect(stale).not.toContain("Set online alert");
  expect(stale).toContain("Set nearby alert");
  expect(stale).toContain("Tracking online stock");
  expect(stale).not.toMatch(/Online stock unconfirmed|not confirmed/i);
  expect(stale).not.toMatch(/alerts paused|checks are temporarily unavailable|retrying/i);
  expect(stale).toContain("Check Costco.com");
  local.mockResolvedValue(new Map());
  expect(await html(path + "/in-store/2007495")).toContain("RestockWire tracks item 2007495 at #");
});
it("keeps US delivery and the warehouse timestamps distinct without treating a reference price as a purchase offer", async () => {
  const item = bundles.find((l) => l.sku === "2007495")!;
  const checked_at = new Date(publicNow() - 5000);
  const checkedAt = new Date(publicNow() - 240000).toISOString();
  stock.set(item.key, {
    listing: item.key, state: "available", candidate: "available", price: null, checked_at, last_restock: null, streak: 2,
  });
  local.mockResolvedValue(new Map([["454", { status: "NOSTOCK", checkedAt }]]));
  for (const path of [
    costcoRoot + "/warehouses", irvine.regionPath, irvine.cityPath, irvine.path, costcoRoot + "/in-store/2007495",
    irvine.path + "/queue/2007495", irvine.path + "/in-store/2007495",
  ]) {
    const content = await html(path);
    expect(content, path).toContain("In stock online");
    expect(content, path).toContain(checked_at.toISOString());
    expect(content, path).toContain(checkedAt);
    expect(content, path).not.toMatch(/schema.org\/InStock|\$0\.00|Queue open/);
  }
  expect(await html(irvine.path + "/in-store/2007501")).not.toContain("Warehouse #454 history");
  stock.clear();
  local.mockResolvedValue(new Map());
});
it("links from the directory into every level, and from each location to all three views of each product", async () => {
  local.mockResolvedValue(new Map());
  for (const [parent, child] of [
    [costcoRoot + "/warehouses", irvine.regionPath],
    [irvine.regionPath, irvine.cityPath],
    [irvine.cityPath, irvine.path],
  ]) {
    expect(await html(parent)).toContain('href="' + child + '"');
  }
  const store = await html(irvine.path);
  for (const item of bundles) {
    const itemPath = irvine.path + "/" + item.sku;
    expect(store).toContain('href="' + itemPath + '"');
    const content = await html(itemPath);
    for (const m of methods) expect(content).toContain('href="' + irvine.path + "/" + m + "/" + item.sku + '"');
  }
  for (const m of methods) expect(store).toContain('href="' + irvine.path + "/" + m + '"');
});
it("offers the alert for the product on the page under each Costco status and at the end of the history by product", async () => {
  local.mockResolvedValue(new Map());
  const tracked = bundles.find((l) => l.sku === "2007495")!;
  const other = bundles.find((l) => l.sku !== "2007495")!;
  const add = (l: (typeof bundles)[number]) => "/pokemon/setup?add=" + l.product.id + "&amp;focus=costco";
  // Directory, state and city pages: the nearby alert of the item tracked in stores, right under the verdict.
  for (const path of [costcoRoot + "/warehouses", irvine.regionPath, irvine.cityPath]) {
    const page = await html(path);
    const verdict = page.indexOf("data-pokemon-verdict");
    const button = page.indexOf(add(tracked) + "&amp;near=1&amp;step=2");
    expect(verdict, path).toBeGreaterThan(-1);
    expect(button, path).toBeGreaterThan(verdict);
    expect(button - verdict, path).toBeLessThan(700);
    expect(page, path).toContain("Alert me at the next restock");
    expect(page, path).toContain('href="/pokemon/setup?focus=costco"');
  }
  // A warehouse page without a fresh reading still carries a button for the tracked item.
  for (const path of [irvine.path, irvine.path + "/in-store"]) {
    expect(await html(path), path).toContain('href="' + add(tracked) + '"');
  }
  // The three routes of one bundle: the button opens the setup with that bundle picked.
  for (const m of methods) {
    for (const place of [costcoRoot, irvine.path]) {
      const path = place + "/" + m + "/" + other.sku;
      const page = await html(path);
      expect(page, path).toContain('href="' + add(other) + '"');
      expect(page, path).toContain("Alert me for this bundle");
    }
  }
  // A bundle that is not tracked in stores says what an alert does cover, next to the same button.
  const untracked = await html(irvine.path + "/in-store/" + other.sku);
  expect(untracked).toContain("Not tracked in stores");
  expect(untracked).toContain("Alerts cover its Costco.com delivery restocks.");
  expect(untracked.indexOf("Alerts cover its Costco.com")).toBeGreaterThan(untracked.indexOf("Not tracked in stores"));
  // Route pages without a bundle open the Costco setup.
  for (const m of ["online", "queue"]) {
    const page = await html(costcoRoot + "/" + m);
    expect(page, m).toContain("Set Costco alerts");
  }
});
it("does not allow encoded slashes or a fake warehouse number", async () => {
  await expect(Page(input(irvine.path.replace("454", "9999999")))).rejects.toThrow("404");
  await expect(
    Page({ params: Promise.resolve({ parts: ["us", "retailers", "costco", "online/2007495"] }) }),
  ).rejects.toThrow("404");
});

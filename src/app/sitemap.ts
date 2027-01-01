import { paths } from "@/lib/pokemon/pages";
import type { MetadataRoute } from "next";

import { searchHold } from "@/lib/gold/hold";
import { corePages as goldPages } from "@/lib/gold/pages";
import { corePages as gpuPages } from "@/lib/gpu/pages";
import { corePages } from "@/lib/ps5/pages";

// The dedicated feeds also enumerate the geographic trees.
export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "https://restockwire.com";
  if (process.env.NEXT_PUBLIC_INDEXABLE !== "1") return [];
  return ["/", "/about", "/contact", "/privacy", "/terms", "/refunds", ...paths, ...corePages.map((page) => page.path), ...gpuPages.map((page) => page.path), ...(searchHold ? [] : goldPages.map((page) => page.path))].map((path) => ({ url: new URL(path, base).href }));
}

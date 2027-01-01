/**
 * The square console picture for small tiles. The full picture (`photo` in the catalog) keeps its subject inside
 * the middle band a wide panel shows, so in a square tile it would be mostly margin.
 * Both are drawn by RestockWire: see src/components/ps5/ConsoleArt.tsx and scripts/ps5-art.tsx.
 */
import type { Model } from "./catalog";

export const thumb = (id: Model) => "/ps5/" + id + "-thumb.webp";

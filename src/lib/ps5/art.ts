/**
 * The square console picture for small tiles. The full picture (`photo` in the catalog) is the product photo:
 * retail box, console and controller side by side, too small to read in a 40 px tile. The square one is the
 * console and controller cut from that photo by scripts/ps5-thumbs.mjs.
 */
import type { Model } from "./catalog";

export const thumb = (id: Model) => "/ps5/" + id + "-thumb.webp";

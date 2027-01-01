/**
 * The square card picture for small tiles. The full picture (`photo` in the catalog) keeps its subject inside the
 * middle band a wide panel shows. Both are drawn by RestockWire: see src/components/gpu/GpuArt.tsx and
 * scripts/gpu-art.tsx. No maker's logo or trade dress is copied.
 */
import { cards, type Model } from "./catalog";

export const thumb = (id: Model) => "/gpu/" + cards[id].slug + "-thumb.webp";

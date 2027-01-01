"use client";

import { useEffect } from "react";
import { track } from "@/lib/track";
import type { pokemonReceipt } from "@/lib/pokemon/receipt";

export function AccountVisit({ receipt }: { receipt: Awaited<ReturnType<typeof pokemonReceipt>> }) {
  useEffect(() => {
    if (!receipt) return;
    try {
      const key = "rw:pokemon:purchase";
      if (sessionStorage.getItem(key) === receipt.id) return;
      sessionStorage.setItem(key, receipt.id);
    } catch { /* The same event ID is also used for deduplication by analytics. */ }
    track("purchase", receipt);
  }, [receipt]);
  return null;
}

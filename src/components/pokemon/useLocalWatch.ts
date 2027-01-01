"use client";

import { useEffect, useState } from "react";
import type { Retailer } from "@/lib/pokemon/catalog";
import {
  allowsLocal, maxRadius, maxStores, sameArea, sortStores, tickedStores, type Area, type NearbyStore,
} from "@/lib/pokemon/local";

type Result = { zip: string; error?: string; stores: NearbyStore[]; version: number };
// Ticks belong to one ZIP. A different ZIP starts again from its nearest stores.
type Picks = { zip: string; ids: string[] };
const picksOf = (area?: Area | null): Picks | null => area?.stores ? { zip: area.zip, ids: area.stores } : null;

// `optional` is the setup flow: there is no switch. A typed ZIP asks for
// in-store alerts, an empty one declines them, and a ZIP with no store
// nearby simply leaves them off instead of blocking the next step.
export function useLocalWatch(ids: string[], excluded: Retailer[], saved?: Area | null, fresh = false, requestedLocal = false, optional = false) {
  const eligible = allowsLocal(ids, excluded);
  const [enabled, setEnabled] = useState(!!saved || requestedLocal);
  const [zip, setZip] = useState(saved?.zip ?? "");
  const [picks, setPicks] = useState<Picks | null>(() => picksOf(saved));
  const [edited, setEdited] = useState(false);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<Result>();
  const active = eligible && (optional ? zip !== "" : enabled);
  const requested = active && /^\d{5}$/.test(zip);
  useEffect(() => {
    if (!requested) return;
    const abort = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/pokemon/nearby", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ zip, miles: maxRadius }), cache: "no-store",
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(8500)]),
        });
        const data = await response.json();
        if (!abort.signal.aborted) setResult({ zip, version,
          stores: response.ok && Array.isArray(data.stores) ? data.stores : [], error: data.error });
      } catch {
        if (!abort.signal.aborted) setResult({ zip, version, stores: [], error: "Can’t check nearby stores. Try again." });
      }
    }, 220);
    return () => { window.clearTimeout(timer); abort.abort(); };
  }, [requested, zip, version]);

  const hit = result && result.version === version && result.zip === zip ? result : null;
  const stores = hit?.stores ?? [];
  // Every store in range can be ticked, with or without a current report.
  const matches = stores;
  // An account's saved area stays exactly as saved until a store or the ZIP changes.
  const kept = !fresh && !edited && !!saved && saved.zip === zip ? saved : null;
  const chosen = tickedStores(matches, picks && picks.zip === zip ? picks.ids : null, kept);
  const checking = requested && !hit;
  const area: Area | null = !requested ? null : kept ? kept
    : hit && chosen.length ? { zip, miles: maxRadius, stores: sortStores(chosen) } : null;
  // The lookup answered and nothing is ticked: no store in range, or every tick was removed.
  const declined = optional && !!hit && !hit.error && !area;
  const invalid = active && !area && !declined;
  const none = hit && !stores.length
    ? "No Costco stores within " + maxRadius + " miles." + (optional ? "" : " Try another ZIP.") : undefined;
  const error = !active ? undefined : zip && !requested ? (optional ? "ZIP needs 5 digits." : "Enter all 5 digits.") :
    hit?.error || (optional ? undefined : none || (hit && !chosen.length ? "Tick at least one store." : undefined));
  return {
    eligible, active, stores, matches, chosen, zip, area, checking, invalid, error, none: optional ? none : undefined,
    full: chosen.length >= maxStores,
    retry: () => setVersion(n => n + 1),
    toggle(on: boolean) { setEnabled(on); },
    setZip(value: string) {
      const next = value.replace(/\D/g, "").slice(0, 5);
      if (next !== zip) setEdited(true);
      setZip(next);
    },
    toggleStore(id: string) {
      const on = chosen.includes(id);
      if (!on && (chosen.length >= maxStores || !matches.some(s => s.id === id))) return;
      // The list is in distance order. An older area with more stores keeps the nearest ones.
      const next = on ? chosen.filter(k => k !== id) : [...chosen, id];
      setPicks({ zip, ids: matches.map(s => s.id).filter(k => next.includes(k)).slice(0, maxStores) });
      setEdited(true);
    },
    reset(value?: Area | null) {
      setZip(value?.zip ?? ""); setPicks(picksOf(value)); setEdited(!!value && !sameArea(value, saved));
      setEnabled(!!value); setResult(undefined); setVersion(n => n + 1);
    },
  };
}
export type LocalWatch = ReturnType<typeof useLocalWatch>;

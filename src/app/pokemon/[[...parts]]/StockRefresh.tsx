"use client";
import { normalMs } from "@/lib/pokemon/cadence";
import { stockClock } from "@/lib/pokemon/stockClock";
import { versionOf, type Revisions, type Scope } from "@/lib/pokemon/publicCycle";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";

const Clocks = createContext<Revisions | null>(null);

export function CheckClock({ at, item, items, warehouse, label, className }: {
  at: number; item?: string; items?: string[]; warehouse?: string; label?: string; className?: string;
}) {
  const data = useContext(Clocks);
  const latest = data && (warehouse ? data.stores[warehouse]?.[1] : item ? data.listings[item]?.[1] :
    items?.reduce((max, k) => Math.max(max, data.listings[k]?.[1] || 0), 0));
  const stamp = Math.max(at, latest || 0);
  return <time className={className} dateTime={new Date(stamp).toISOString()}>{label}{stockClock(stamp)}</time>;
}

export function StockRefresh({ initial, scope, children }: {
  initial: { version: string; at: number } | null; scope: Scope; children: ReactNode;
}) {
  const router = useRouter();
  const [clocks, setClocks] = useState<Revisions | null>(null);
  useEffect(() => {
    let next = Date.now() + normalMs;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    let request: AbortController | undefined;
    const refresh = async () => {
      clearTimeout(timer);
      if (disposed || document.visibilityState !== "visible" || request) return;
      if (Date.now() >= next) {
        next = Date.now() + normalMs;
        request = new AbortController();
        const timeout = setTimeout(() => request?.abort(), 10000);
        try {
          const res = await fetch("/api/pokemon/changes" + (scope.stores?.length ? "?stores=1" : ""), {
            signal: request.signal,
          });
          if (!res.ok || res.status === 204) throw new Error("No publication");
          const rev: Revisions = await res.json();
          if (disposed) return;
          if (!initial || !Number.isFinite(rev.at) || rev.at < initial.at || versionOf(rev, scope) !== initial.version) {
            router.refresh();
          } else {
            // Advance clocks without redownloading the React tree. Never attach
            // a newer timestamp to an older price when a transition was detected.
            setClocks(rev);
          }
        } catch {
          // Normal server-side reads still expire unsafe stock if the producer is down.
          if (!disposed) router.refresh();
        } finally {
          clearTimeout(timeout);
          request = undefined;
        }
      }
      if (!disposed && !document.hidden) timer = setTimeout(refresh, Math.max(0, next - Date.now()));
    };
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      clearTimeout(timer);
      request?.abort();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, scope, initial]);
  const current = initial && clocks && clocks.at >= initial.at && versionOf(clocks, scope) === initial.version ? clocks : null;
  return <Clocks.Provider value={current}>{children}</Clocks.Provider>;
}

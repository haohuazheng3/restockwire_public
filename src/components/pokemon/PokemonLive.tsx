"use client";

import { useEffect, useState } from "react";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { PublicDelay } from "./PublicDelay";
import { StockIcon } from "@/components/stock/StockIcon";
import { plans, monitoredShops, retailers, type Retailer } from "@/lib/pokemon/catalog";
import { productMsrp } from "@/lib/pokemon/prices";
import { publicDelayMs } from "@/lib/pokemon/publicCycle";
import { normalMs, watchedMs } from "@/lib/pokemon/cadence";
import { TierNote } from "@/components/site/TierNote";
import { stockClock } from "@/lib/pokemon/stockClock";
import { buyerUrl } from "@/lib/pokemon/buying";
import { atRetail, boardRows, type PublicBoard } from "@/lib/pokemon/liveBoard";
import { isHeld, status } from "@/lib/pokemon/signals";
import { ProductThumb } from "./ProductThumb";

type Loaded = { data: PublicBoard; now: number };
const money = (price: number) => "$" + (price / 100).toFixed(2);

function PriceComparison({ id, price }: { id: string; price: number | null }) {
  if (!price) return null;
  const msrp = productMsrp(id);
  if (!msrp) return null;
  return (
    <span className="block text-[0.6875rem] font-medium text-ink-2">
      {msrp === price ? "At MSRP" : money(Math.abs(price - msrp)) + (price > msrp ? " over MSRP" : " below MSRP")}
    </span>
  );
}

function usePublicStock(initial: PublicBoard | null) {
  const [loaded, setLoaded] = useState<Loaded | null>(initial ? { data: initial, now: initial.now } : null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    let busy = false;
    let next = initial ? Math.min(initial.now + publicDelayMs, Date.now()) + normalMs : 0;
    let timer: ReturnType<typeof setTimeout>;
    let request: AbortController | undefined;
    async function refresh() {
      clearTimeout(timer);
      if (disposed || document.hidden || busy) return;
      if (Date.now() >= next) {
        busy = true;
        next = Date.now() + normalMs;
        request = new AbortController();
        const timeout = setTimeout(() => request?.abort(), 12_000);
        try {
          const res = await fetch("/api/pokemon/live", { signal: request.signal });
          if (!res.ok) throw new Error("Live board unavailable");
          const data: PublicBoard = await res.json();
          if (!data.rows?.length || !Number.isFinite(data.now)) throw new Error("Empty response");
          if (disposed) return;
          const age = Math.max(0, Number(res.headers.get("age")) || 0);
          setLoaded({ data, now: data.now + age * 1000 });
          setFailed(false);
        } catch {
          if (!disposed) {
            // Never leave a stale green badge on screen: only the states a page may carry stay, without a check time.
            setLoaded((prev) => prev && {
              now: prev.now,
              data: { now: prev.data.now, rows: prev.data.rows.flatMap((r) => isHeld(r.state) ? [{ ...r, price: null, at: null }] : []) },
            });
            setFailed(true);
          }
        } finally {
          busy = false;
          clearTimeout(timeout);
        }
      }
      if (!disposed && !document.hidden) timer = setTimeout(refresh, Math.max(0, next - Date.now()));
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      clearTimeout(timer);
      request?.abort();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [initial]);
  return { loaded, failed };
}

export default function PokemonLive({ initial = null }: { initial?: PublicBoard | null }) {
  const [shop, setShop] = useState<Retailer | "">("");
  const [filter, setFilter] = useState<"all" | "stock" | "msrp">("all");
  const { loaded, failed } = usePublicStock(initial);
  const items = boardRows(loaded?.data ?? null, shop, loaded?.now ?? 0);
  const inStock = items.filter((row) => row.available.length > 0);
  const retail = inStock.filter((row) => atRetail(row.product.id, row.best.price));
  const included = new Set(items.flatMap((item) => item.offers.map((offer) => offer.key)));
  const latest = loaded && Math.max(0, ...loaded.data.rows.map((r) => included.has(r.key) ? r.at ?? 0 : 0));
  const ready = !!loaded && !!latest && loaded.now - latest <= 90_000;
  const visible = filter === "msrp" ? retail : filter === "stock" ? inStock : items;
  const setup = "/pokemon/setup" + (shop ? "?focus=" + shop : "");
  return (
    <div className="mx-auto max-w-6xl px-4 pt-5 sm:pt-8" lang="en" dir="ltr" data-board="pokemon">
      <section className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3" aria-labelledby="live-heading">
        <div className="max-w-2xl">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs font-medium text-ink-2">
            <span className={`inline-block size-2 rounded-full ${ready ? "bg-ok" : "bg-ink/30"}`} />
            <span>Pokémon Live · US</span>
            <PublicDelay />
            {ready ? <time dateTime={new Date(latest).toISOString()}>{stockClock(latest, true)}</time>
              : !loaded && !failed ? <span>Checking stock…</span> : null}
          </div>
          <h1 className="display text-[clamp(1.375rem,6.7vw,1.65rem)] leading-tight text-balance sm:text-4xl" id="live-heading">Pokémon card restock alerts</h1>
          <p data-pokemon-verdict="" className="mt-2 max-w-xl text-sm leading-relaxed text-ink-2 sm:text-base">
            Check Pokémon TCG stock free at {new Intl.ListFormat("en-US").format(monitoredShops.map(k => retailers[k]))}.
            {" "}RestockWire sends Phone Push and email alerts when a matching offer returns.
          </p>
          <TierNote seconds={watchedMs / 1000} />
        </div>
        <div className="flex items-center gap-3 sm:flex-col sm:gap-2">
          <Link href={setup} className="btn btn-primary min-h-11 shrink-0 whitespace-nowrap"><StockIcon name="bell" />Set up alerts</Link>
          <Link href="/pokemon/pricing" className="text-xs leading-snug text-ink-2 hover:text-accent sm:text-sm">
            <span className="font-semibold text-ink">From ${plans[0].usd}/mo</span><span className="hidden sm:inline"> · </span>
            <span className="block whitespace-nowrap sm:inline">{plans[0].limit} products</span>
          </Link>
        </div>
      </section>
      <nav className="mt-4 grid grid-cols-4 items-center gap-1 text-xs font-medium text-accent sm:flex sm:gap-x-6 sm:text-sm" aria-label="Stock tools">
        {([
          ["log", "History", "/pokemon/us/restock-history"],
          ["tag", "At MSRP", buyerUrl("at-msrp")],
          ["pin", "Costco", buyerUrl("costco-restock-alerts")],
          ["time", "Timing", "/pokemon/help/timing"],
        ] as const).map(([icon, label, path]) => (
          <Link key={path} href={path} className="inline-flex min-h-11 flex-col items-center justify-center gap-1.5 hover:underline sm:flex-row"><StockIcon name={icon} />{label}</Link>
        ))}
      </nav>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <div className="flex grow justify-between rounded-full bg-[var(--fill-1)] p-1 text-xs font-medium min-[372px]:grow-0 sm:text-sm" role="group" aria-label="Filter by shipping price">
          {([["all", "All", items.length], ["stock", "In stock", inStock.length], ["msrp", "≤ MSRP", retail.length]] as const).map(([key, label, n]) => (
            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
              className="min-h-9 grow cursor-pointer rounded-full px-1.5 whitespace-nowrap text-ink-2 aria-pressed:bg-pane aria-pressed:text-ink aria-pressed:shadow-sm sm:px-4">
              {label} <span className="ms-0.5 text-xs tabular-nums text-ink-3">{key === "all" || loaded ? n : "–"}</span>
            </button>
          ))}
        </div>
        <div className="relative min-w-0 grow min-[372px]:grow-0">
          <select aria-label="Filter by retailer" value={shop} onChange={(e) => setShop(e.target.value as Retailer | "")}
            className="h-11 w-full cursor-pointer appearance-none rounded-full border border-line bg-pane ps-3 pe-8 text-sm font-medium text-ink sm:ps-4 sm:pe-10">
            <option value="">All retailers</option>
            {monitoredShops.map((k) => <option key={k} value={k}>{retailers[k]}</option>)}
          </select>
          <StockIcon name="down" className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-ink-2" />
        </div>
      </div>
      {filter === "msrp" && <p className="mt-2 text-xs text-ink-2">In stock for shipping at or below this edition’s US MSRP. Tax and shipping are extra.</p>}
      <div className="mt-4 grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        {visible.map(({ product, offers, state, available, best }) => (
          <article key={product.id} className="pane min-w-0 px-4 pt-4">
            <div className="flex items-center gap-3">
              <ProductThumb id={product.id} />
              <div className="min-w-0 flex-1">
                <span className="block text-xs font-medium text-ink-2">{product.series}</span>
                <h2 className="mt-0.5 text-sm font-semibold tracking-tight sm:text-base">
                  <Link href={shop ? best.path : product.path} className="hover:text-accent">{product.name}</Link>
                </h2>
              </div>
              <Link className="grid size-10 shrink-0 place-items-center rounded-full bg-accent/10 text-accent hover:bg-accent/20 [&>svg]:size-5"
                aria-label={"Set alert for " + product.title}
                href={"/pokemon/setup?add=" + product.id + (shop ? "&focus=" + shop : "") + (filter === "msrp" ? "&msrp=1" : "")}><StockIcon name="bell" /></Link>
            </div>
            <details className="group mt-3 border-t border-line">
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 py-2 text-xs [&::-webkit-details-marker]:hidden">
                <span className={available.length ? "font-semibold text-ok" : "font-medium text-ink-2"}>
                  {loaded ? status[state] : failed ? status.unknown : "Checking…"}
                </span>
                <span className="ms-auto text-end font-medium text-ink-2">
                  {available.length ? retailers[best.store] + (best.price ? " · " + money(best.price) : "")
                    : shop ? retailers[shop] : product.stores.length === 1 ? retailers[product.stores[0]] : product.stores.length + " retailers"}
                  {!!available.length && <PriceComparison id={product.id} price={best.price} />}
                </span>
                <svg className="size-4 shrink-0 text-ink-3 group-open:rotate-180" aria-hidden viewBox="0 0 20 20" fill="none">
                  <path d="m5 8 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </summary>
              <ul className="divide-y divide-line border-t border-line pb-2">
                {offers.map((o) => (
                  <li key={o.key}>
                    <Link href={o.path} className="flex min-h-11 items-center justify-between gap-2 py-2 text-xs hover:text-accent">
                      <span>{retailers[o.store]}{o.variant ? " · " + o.variant : ""} ↗</span>
                      <span className={o.state === "available" ? "text-end font-semibold text-ok" : "text-end text-ink-2"}>
                        {status[o.state]}{o.price ? " · " + money(o.price) : ""}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          </article>
        ))}
      </div>
      {visible.length === 0 && (
        <div className="pane py-10 text-center">
          <p className="font-medium">{!loaded && !failed ? "Checking stock…" :
            "No confirmed online stock" + (filter === "msrp" ? " at or below MSRP" : "") + (shop ? " at " + retailers[shop] : "") + "."}</p>
          {filter === "msrp" && <Link className="mt-3 inline-flex min-h-11 items-center rounded-full bg-accent px-5 text-sm font-medium text-white" href={buyerUrl("at-msrp")}>Find your MSRP and set a limit →</Link>}
          <button type="button" className="mx-auto mt-2 block min-h-11 cursor-pointer p-2 text-sm font-medium text-accent" onClick={() => setFilter("all")}>View all products</button>
        </div>
      )}
      <nav className="mt-6 flex flex-wrap gap-x-5 gap-y-3 text-sm text-accent" aria-label="More Pokémon stock information">
        <Link href="/pokemon/us">All series</Link>
        <Link href="/pokemon/us/releases">Releases</Link>
        <Link href="/pokemon/us/msrp">Retail prices</Link>
        <Link href="/pokemon/us/buying-guide">Buying guide</Link>
      </nav>
    </div>
  );
}

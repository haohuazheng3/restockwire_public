"use client";

import { useId, useState, type ReactNode } from "react";
import { byId, monitoredShops, retailers, type Retailer } from "@/lib/pokemon/catalog";
import { alertRouteLabels, alertRoutes, matchesRoutes, preferenceView, type AlertRoute } from "@/lib/pokemon/alertRoutes";
import { localProduct, maxStores, warehouseItem } from "@/lib/pokemon/local";
import { nearestZip } from "@/lib/pokemon/zipLocate";
import { track } from "@/lib/track";
import type { LocalWatch } from "./useLocalWatch";
import "./AlertPreferences.css";

type Choice = AlertRoute | "in-store" | Retailer;
const glyphs: Record<Choice, ReactNode> = {
  shipping: <><path d="M2 6h13v11H8m-5 0H2V9m13 0h4l3 4v4h-2m-5 0h1M3 12h6" /><circle cx="6" cy="17.5" r="2.1" /><circle cx="18" cy="17.5" r="2.1" /></>,
  preorder: <><rect x="3.5" y="5" width="17" height="16" rx="3" /><path d="M8 3v4m8-4v4M4 10h16m-12 5 2.5 2.5L16 13" /></>,
  drawing: <><path d="M2 6.5 20 4l.7 4.6a3 3 0 0 0 .8 6l.5 3.6L4 21l-.6-4.4a3 3 0 1 0-.9-6ZM15 8l.2 1.2m.4 2.8.2 1.2m.4 2.8.2 1.2M7 13l1.8 1.5L12 10" /></>,
  queue: <><path d="M5 3h14M5 21h14M7 3v4c0 2 3 3 5 5-2 2-5 3-5 5v4m10 0v-4c0-2-3-3-5-5 2-2 5-3 5-5V3M8 7h8m-7 10h6" /></>,
  invitation: <><rect x="2.5" y="5" width="19" height="14" rx="3" /><path d="m3.5 7 7 5.3a2.5 2.5 0 0 0 3 0l7-5.3" /></>,
  "in-store": <><path d="M4 12v8h16v-8M4.5 4h15l2.5 6a3.3 3.3 0 0 1-6.6 0 3.4 3.4 0 0 1-6.8 0A3.3 3.3 0 0 1 2 10zM10 20v-5h4v5M8.6 10l1-6m5.8 6-1-6" /></>,
  target: <g stroke="none" fill="#e32230"><circle cx="12" cy="12" r="4.2" /><circle cx="12" cy="12" r="9" fill="none" stroke="#e32230" strokeWidth="3.6" /></g>,
  walmart: <g fill="#ffad00" stroke="none">{[0,60,120,180,240,300].map(v => <path key={v} transform={`rotate(${v} 12 12)`} d="M10.25 2.7Q10 1 12 1t1.75 1.7L13 8q-1 1-2 0Z" />)}</g>,
  amazon: <><path d="M7 7c1-5 10-5 10 0v7l1.5 1.6m-2-7.5c-4-.4-10 .4-10 4.6s7.5 4.2 10-1.2" strokeWidth="2.9" /><path d="M2 17q8 7.7 18 1.8m-2.3-1.4 3.8-.4-.9 3.4" stroke="#f7941d" strokeWidth="1.8" /></>,
  costco: <><path d="M22 6c-2-3-11-4-15 2-5 7 .3 12 12 8l1-4c-6 3-9 1-7-2 1-2 5-2 8-.5z" fill="#e62443" stroke="none"/><path d="M2 18.5h17M1 21h17" stroke="#1474b7" strokeWidth="1.65"/></>,
};
const short: Partial<Record<Choice, string>> = { shipping: "Shipping" };

function Glyph({ name }: { name: Choice }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"
    strokeLinejoin="round" className="pk-choice-icon" aria-hidden="true">{glyphs[name]}</svg>;
}
function Check({ on }: { on: boolean }) {
  return <span className="pk-choice-dot" aria-hidden="true">{on &&
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
      <path d="m3 8 3 3 7-7" />
    </svg>}</span>;
}

function Tile({ name, label, on, change }: { name: Choice; label: string; on: boolean; change: () => void }) {
  return <label className="pk-choice" data-on={on} data-name={name} title={name === "invitation" ? "Amazon · Request an invite (beta)" : label}>
    <input type="checkbox" className="sr-only" aria-label={label} aria-description={name === "invitation" ? "Amazon · Request an invite (beta)" : undefined} checked={on} onChange={change} />
    <Glyph name={name} />
    <span className="pk-choice-text">{short[name] || label}{name === "invitation" &&
        <span className="pk-beta">Beta</span>}</span>
    <Check on={on} />
  </label>;
}

function Group({ title, all, reset, children, disabled, status, bare }: {
  title: string; all: boolean; reset: () => void; children: ReactNode; disabled?: boolean; status?: string;
  /** In a dashboard row the row itself carries the title. */
  bare?: boolean;
}) {
  return (
    <fieldset className="min-w-0" disabled={disabled}>
      <legend className="sr-only">{title}</legend>
      <div className="mb-1.5 flex min-h-8 items-center justify-between gap-2">
        {bare ? <span className="text-xs text-ink-2">Choose one or more</span> :
          <h3 aria-hidden="true" className="text-[15px] font-semibold tracking-tight">{title}</h3>}
        {all ? <span className="text-xs font-medium text-ink-2">{status || "All selected"}</span> :
          <button type="button" onClick={reset} aria-label={"Select all " + title.toLowerCase()}
            className="min-h-8 !text-xs !font-semibold !text-accent hover:underline disabled:opacity-60">Select all</button>}
      </div>
      <div className={title === "Retailers" ? "pk-stores" : "pk-types"}>{children}</div>
    </fieldset>
  );
}

type Props = {
  ids: readonly string[];
  excludedRoutes: readonly AlertRoute[];
  excludedRetailers: readonly Retailer[];
  onRoutes: (next: AlertRoute[]) => void;
  onRetailers: (next: Retailer[]) => void;
  local: LocalWatch;
  addLocal?: () => void;
  removeLocal?: () => void;
  disabled?: boolean;
  setup?: boolean;
  /**
   * One aspect only, for a dashboard row. Without it the aspects show together (the setup flow, the lightbox).
   * A dashboard row lists every retailer and every alert type, whatever products are picked (owner, 2027-01-01).
   */
  part?: "types" | "stores" | "retailers";
  /** The dashboard: the in-store switch is always there. With every slot in use, a tap leads to the products. */
  onFull?: () => void;
  // A link asked for in-store alerts, and the private ZIP did not travel with it.
  zipLost?: boolean;
};

type Locating = "idle" | "asking" | "located" | "blocked" | "unavailable" | "outside";
const locatingNotes: Partial<Record<Locating, string>> = {
  asking: "Finding your location…",
  blocked: "Location is blocked for this site. Enter a ZIP instead.",
  unavailable: "Can’t read your location. Enter a ZIP instead.",
  outside: "No US ZIP area near your location. Enter a ZIP instead.",
};
const firstStores = 6;
const pin = <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.75"/></>;

// The position stays in this browser. Only the ZIP area it falls in is used,
// and only the outcome is recorded, never the position or the ZIP.
function useNearMe(local: LocalWatch, onZip?: (zip: string) => void) {
  const [locating, setLocating] = useState<Locating>("idle");
  function located(result: Locating) {
    setLocating(result);
    track("pokemon_store_stock", { action: "near_me", result });
  }
  function locate() {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return located("unavailable");
    setLocating("asking");
    navigator.geolocation.getCurrentPosition(
      position => {
        nearestZip(position.coords.latitude, position.coords.longitude).then(zip => {
          if (zip) (onZip ?? local.setZip)(zip);
          located(zip ? "located" : "outside");
        }, () => located("unavailable"));
      },
      error => located(error.code === error.PERMISSION_DENIED ? "blocked" : "unavailable"),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  }
  return { locating, setLocating, locate };
}

function ZipRow({ local, tip, locating, locate, change, placeholder }: {
  local: LocalWatch; tip: string; locating: Locating; locate: () => void; change: (value: string) => void; placeholder: string;
}) {
  return (
    <div className="pk-local scroll-mb-40 [dialog_&]:scroll-mb-0">
      <label className="search-field flex h-11 min-w-0 items-center gap-1.5 rounded-xl border border-line bg-pane px-2.5 forced-colors:focus-within:outline-2">
        <svg viewBox="0 0 24 24" className="size-4 shrink-0 text-ink-2" stroke="currentColor" fill="none" strokeWidth="1.8" aria-hidden>{pin}</svg>
        <input type="text" inputMode="numeric" autoComplete="postal-code" placeholder={placeholder} aria-label="ZIP code"
          maxLength={5} value={local.zip} aria-describedby={tip}
          aria-invalid={!!local.error} data-private="true" className="search-input h-full min-w-0 flex-1 appearance-none bg-transparent text-base tabular-nums"
          onFocus={e => e.currentTarget.closest(".pk-local")?.scrollIntoView({ block: "nearest" })}
          onChange={e => change(e.target.value)} />
      </label>
      <button type="button" onClick={locate} disabled={locating === "asking"} aria-busy={locating === "asking"}
        className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-pane px-3 !text-sm !font-semibold whitespace-nowrap !text-accent hover:bg-accent/10 disabled:opacity-60">
        {locating === "asking" ? <span className="spinner" aria-hidden /> :
          <svg viewBox="0 0 24 24" className="size-4 shrink-0" stroke="currentColor" fill="none" strokeWidth="1.8" aria-hidden>{pin}</svg>}
        Near me
      </button>
    </div>
  );
}

function StoreList({ local, all, showAll }: { local: LocalWatch; all: boolean; showAll: (value: boolean) => void }) {
  const lastTicked = local.stores.reduce((last, s, i) => local.chosen.includes(s.id) ? i : last, -1);
  const visible = all ? local.stores : local.stores.slice(0, Math.max(firstStores, lastTicked + 1));
  const hidden = local.stores.length - visible.length;
  return (
    <div role="group" aria-label="Costco stores to watch" data-private="true"
      className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-pane">
      {visible.map(s => {
        const on = local.chosen.includes(s.id);
        const blocked = !on && local.full;
        return (
          <button key={s.id} type="button" role="checkbox" aria-checked={on} aria-disabled={blocked || undefined}
            onClick={() => { if (!blocked) local.toggleStore(s.id); }}
            className={"flex w-full min-w-0 items-center gap-3 px-3 py-2.5 text-start !text-sm !font-normal !text-ink " +
              (on ? "bg-accent/[.08]" : blocked ? "opacity-50" : "hover:bg-ink/[.04]")}>
            <span aria-hidden className={"flex size-5 shrink-0 items-center justify-center rounded-md border text-xs font-bold " +
              (on ? "border-accent bg-accent" : "border-ink/25 bg-pane")} style={on ? { color: "var(--accent-ink)" } : undefined}>
              {on ? "✓" : ""}
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{s.label}</span>
            <span className="shrink-0 text-xs tabular-nums text-ink-2">
              {s.distance ? "~" + s.distance + " mi" : "Same ZIP area"}
            </span>
          </button>
        );
      })}
      {hidden > 0 && <button type="button" onClick={() => showAll(true)}
        className="w-full px-3 py-2.5 text-center !text-sm !font-medium !text-ink-2 hover:bg-ink/[.04]">
        Show {hidden} more
      </button>}
    </div>
  );
}

// Setup has no switch. The ZIP box shows for any Costco pick. In-store reports
// cover one Costco item, named beside the heading unless it is the only pick.
// A ZIP asks for them, an empty box declines.
function NearbyStock({ ids, local, disabled, zipLost }: Pick<Props, "ids" | "local" | "disabled" | "zipLost">) {
  const tip = useId();
  const [all, showAll] = useState(false);
  const picked = ids.includes(localProduct);
  // Only that a ZIP was given or cleared is recorded, never the ZIP.
  function enter(value: string) {
    const next = value.replace(/\D/g, "").slice(0, 5);
    if (next.length === 5 && local.zip.length < 5) track("pokemon_store_stock", { action: "on", added: !picked });
    if (!next && local.zip.length === 5) track("pokemon_store_stock", { action: "off" });
    showAll(false);
    local.setZip(next);
  }
  const { locating, setLocating, locate } = useNearMe(local, enter);
  if (!local.eligible) return null;
  const note = locatingNotes[locating];
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2" data-name="in-store">
      <legend className="sr-only">Optional in-store alerts</legend>
      <h3 aria-hidden="true" className="text-[15px] font-semibold tracking-tight">
        Costco in-store stock
        {(ids.length > 1 || !picked) && <span className="font-normal text-ink-2"> · {byId.get(localProduct)?.[picked ? "name" : "title"]}</span>}
      </h3>
      <ZipRow local={local} tip={tip} locating={locating} locate={locate} placeholder="ZIP code (optional)"
        change={value => { setLocating("idle"); enter(value); }} />
      <div id={tip} data-private="true" aria-live="polite" className="text-xs leading-5 text-ink-2 empty:hidden">
        {note ? <span className={locating === "asking" ? "" : "text-bad"}>{note}</span>
          : local.checking ? "Finding stores…"
          : local.zip.length === 5 && local.error ? <span className="flex items-center justify-between gap-1">
            <span className="text-bad">{local.error}</span>
            {!local.stores.length && <button type="button" onClick={local.retry} className="shrink-0 py-1 !font-medium !text-accent">Retry</button>}
          </span>
          : local.stores.length ? local.none || local.chosen.length + " of " + maxStores + " ticked"
          : local.none || (zipLost && !local.zip ? "Enter your ZIP again for in-store alerts." : null)}
      </div>
      {!!local.stores.length && <StoreList local={local} all={all} showAll={showAll} />}
    </fieldset>
  );
}

// The member editor keeps one switch, then a ZIP (typed, or read from the
// device) and the stores around it to tick. In-store reports exist for one Costco item only.
function StoreStock({ ids, excludedRetailers, onRetailers, local, addLocal, removeLocal, disabled, onFull }:
  Pick<Props, "ids" | "excludedRetailers" | "onRetailers" | "local" | "addLocal" | "removeLocal" | "disabled" | "onFull">) {
  const tip = useId();
  const [all, showAll] = useState(false);
  const { locating, setLocating, locate } = useNearMe(local);
  // Ticking the box can add the one item with in-store reports. Unticking takes that addition back.
  const [added, setAdded] = useState(false);
  const hasLocal = ids.includes(localProduct);
  if (!local.eligible && !hasLocal && !addLocal && !onFull) return null;
  const title = byId.get(localProduct)?.title ?? "Costco Mini Tins";
  function activate() {
    if (!hasLocal && !addLocal) return onFull?.();
    if (!hasLocal) { addLocal?.(); setAdded(true); }
    else if (excludedRetailers.includes("costco")) onRetailers(excludedRetailers.filter(s => s !== "costco"));
    local.toggle(true);
    track("pokemon_store_stock", { action: "on" });
  }
  const note = locatingNotes[locating];
  const about = hasLocal
    ? (local.eligible ? "" : "Turns Costco back on · ") + title + " · Costco item " + warehouseItem
    : addLocal ? "Adds " + title + " · Costco item " + warehouseItem : "Free a slot to add " + title;
  return (
    <>
      <fieldset disabled={disabled} className="min-w-0">
        <legend className="sr-only">Optional in-store alerts</legend>
        <label className="pk-choice pk-instore" data-on={local.active} data-name="in-store">
          <input type="checkbox" className="sr-only" aria-label="In-store stock near me" aria-describedby={tip + "-about"}
            checked={local.active} onChange={() => {
              if (!local.active) return activate();
              local.toggle(false);
              track("pokemon_store_stock", { action: "off" });
              if (added && hasLocal) removeLocal?.();
              setAdded(false);
            }} />
          <Glyph name="in-store" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold tracking-tight text-ink">In-store stock near me</span>
            <span id={tip + "-about"} className="block text-xs leading-4 font-normal text-ink-2">{about}</span>
          </span>
          <Check on={local.active} />
        </label>
      </fieldset>
      {local.active && (
        <fieldset disabled={disabled} className="min-w-0 space-y-2 rounded-2xl border border-line bg-[var(--fill-1)] p-3">
          <legend className="sr-only">Costco stores near you</legend>
          <ZipRow local={local} tip={tip} locating={locating} locate={() => { showAll(false); locate(); }} placeholder="ZIP code"
            change={value => { setLocating("idle"); showAll(false); local.setZip(value); }} />
          <div id={tip} data-private="true" aria-live="polite" className="min-h-5 text-xs leading-5 text-ink-2">
            {note ? <span className={locating === "asking" ? "" : "text-bad"}>{note}</span>
              : local.checking ? "Finding stores…"
              : local.error ? <div className="flex items-center justify-between gap-1">
                <span className="text-bad">{local.error}</span>
                {local.zip.length === 5 && !local.stores.length &&
                  <button type="button" onClick={local.retry} className="shrink-0 py-1 !font-medium !text-accent">Retry</button>}
              </div>
              : local.stores.length ? local.chosen.length + " of " + maxStores + " ticked" : null}
          </div>
          {!!local.stores.length && <StoreList local={local} all={all} showAll={showAll} />}
        </fieldset>
      )}
    </>
  );
}

export function AlertPreferences({ ids, excludedRoutes, excludedRetailers, onRoutes, onRetailers, local, addLocal, removeLocal, disabled, setup, zipLost, part, onFull }: Props) {
  const view = preferenceView(ids, excludedRetailers, excludedRoutes, local.active);
  const { repair } = view;
  // A dashboard row shows every alert type and every monitored retailer. Together (setup, lightbox) only those
  // the picked products have.
  const routes = part ? alertRoutes : view.routes;
  const available = part ? monitoredShops : view.available;
  const selected = part ? available.filter(k => !excludedRetailers.includes(k)) : view.selected;
  // Ticked retailers whose every alert type is off.
  const paused = part ? selected.filter(s => !matchesRoutes(s, excludedRoutes) && !(local.active && s === "costco" && ids.includes(localProduct)))
    : view.paused;
  const verifyQueue = excludedRoutes.includes("shipping") && !excludedRoutes.includes("queue") &&
    !excludedRetailers.includes("costco") && ids.some(id => byId.get(id)?.stores.includes("costco"));
  const narrowed = !!excludedRoutes.length || !!excludedRetailers.length;
  const shows = (name: NonNullable<Props["part"]>) => !part || part === name;
  return (
    <div className="pk-settings space-y-2.5" data-part={part}>
      {!setup && shows("types") && !!routes.length && <Group title="Alert types" bare={!!part} all={routes.every(r => !excludedRoutes.includes(r))}
        reset={() => onRoutes(excludedRoutes.filter(r => !routes.includes(r)))} disabled={disabled}>
        {routes.map(k => <Tile key={k} name={k} label={alertRouteLabels[k]} on={!excludedRoutes.includes(k)}
          change={() => onRoutes(alertRoutes.filter(r => r === k ? !excludedRoutes.includes(k) : excludedRoutes.includes(r)))} />)}
      </Group>}
      {setup ? <NearbyStock ids={ids} local={local} disabled={disabled} zipLost={zipLost} /> : shows("stores") &&
        <StoreStock ids={ids} excludedRetailers={excludedRetailers} onRetailers={onRetailers} local={local}
          addLocal={addLocal} removeLocal={removeLocal} disabled={disabled} onFull={onFull} />}
      {!setup && shows("retailers") && !!available.length && <Group title="Retailers" bare={!!part} all={available.length === selected.length} status={paused.length ? selected.length - paused.length + " active" : undefined}
        reset={() => onRetailers(excludedRetailers.filter(k => !available.includes(k)))} disabled={disabled}>
        {available.map(k => <Tile key={k} name={k} label={retailers[k]} on={!excludedRetailers.includes(k)}
          change={() => onRetailers(monitoredShops.filter(s => s === k ? !excludedRetailers.includes(k) : excludedRetailers.includes(s)))} />)}
      </Group>}
      {setup && narrowed && <p className="text-xs leading-5 text-ink-2">
        Some retailers or alert types are off.{" "}
        <button type="button" disabled={disabled} className="min-h-8 !font-medium !text-accent"
          onClick={() => { onRetailers([]); onRoutes([]); }}>Turn all on</button>
      </p>}
      {!repair && shows("types") && !!paused.length && <p role="status" className="text-xs text-ink-2">
        {paused.map(k => retailers[k]).join(", ")} · No matching alert type.{" "}
        <button type="button" disabled={disabled} className="min-h-8 !font-medium !text-accent"
          onClick={() => onRoutes(excludedRoutes.filter(r => r !== "shipping"))}>Enable shipping</button>
      </p>}
      {verifyQueue && shows("types") && <p className="text-xs leading-5 text-ink-2">
        Costco queues need manual confirmation. No shipping alerts with Shipping off.
      </p>}
      {repair && !setup && part !== "stores" && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-bad/5 px-3 py-1.5 text-xs leading-5 text-bad">
          <span>{repair.store ? "No retailer for " : "No alerts for "}{repair.product.title}.</span>
          <button type="button" className="min-h-9 !font-medium !text-accent" disabled={disabled}
            onClick={() => { onRetailers(repair.excludedRetailers); onRoutes(repair.excludedRoutes); }}>
            Enable {[repair.store && retailers[repair.store], repair.shipping && "Shipping"].filter(Boolean).join(" + ")}
          </button>
        </div>
      )}
    </div>
  );
}

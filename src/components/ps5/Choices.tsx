"use client";
import { useEffect, useState, useRef, type ReactNode } from "react";
import {
  item,
  routeLabel,
  localRoute,
  models,
  sellers,
  consoles,
  label,
  money,
  shopNames,
  routes,
  type Model,
  type Seller,
  type Route,
} from "@/lib/ps5/catalog";
import { maxPlaces, standardOnly, type Nearby, type Rules } from "@/lib/ps5/rules";
import { post, describeError } from "@/lib/ps5/client";
import { track } from "@/lib/track";
import { ConsoleImage, Icon } from "./Bits";
import { PriceLimit } from "./Price";
type Props = { r: Rules; set: (r: Rules) => void };
function toggle<T>(items: T[], value: T) {
  return items.includes(value) ? items.filter((t) => t !== value) : [...items, value];
}
function Choice({
  on,
  pressed,
  children,
  disabled = false,
  name,
  className = "",
}: {
  on: () => void;
  pressed: boolean;
  children: ReactNode;
  disabled?: boolean;
  name?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={on}
      aria-label={name}
      aria-pressed={pressed}
      className={"ps-choice " + className}
      disabled={disabled}
    >
      {children}
      <span className="ps-tick">
        <Icon name="check" size={14} />
      </span>
    </button>
  );
}
export function Products({ r, set, focus }: { focus?: Model } & Props) {
  const order = focus ? [focus, ...models.filter((m) => m !== focus)] : models;
  return (
    <div className="ps-selection">
      <div className="ps-between ps-step-label">
        <span>Choose one or more</span>
        <button
          type="button"
          className="ps-link"
          onClick={() => set({ ...r, models: r.models.length === 3 ? [] : [...models] })}
        >
          {r.models.length === 3 ? "Clear all" : "Select all"}
        </button>
      </div>
      {order.map((m) => (
        <Choice
          key={m}
          pressed={r.models.includes(m)}
          on={() => set({ ...r, models: toggle(r.models, m) })}
          className="ps-console-option"
        >
          <ConsoleImage model={m} priority />
          <span className="ps-copy">
            <b>{label(m)}</b>
            <small>{consoles[m].drive}</small>
            <span>{money(consoles[m].msrp)}</span>
          </span>
        </Choice>
      ))}
    </div>
  );
}
export function Stores({
  r,
  set,
  near,
  setNear,
  canRemove,
  heading = true,
}: { near: Nearby[] | null; setNear: (n: Nearby[] | null) => void; canRemove: boolean; heading?: boolean } & Props) {
  const [error, fail] = useState("");
  const [busy, loading] = useState(false);
  const [attempt, retry] = useState(0);
  const [expanded, show] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { zip, miles } = r;
  useEffect(() => {
    if (!/^\d{5}$/.test(zip)) return;
    const controller = new AbortController();
    const id = setTimeout(async () => {
      loading(true);
      fail("");
      try {
        const response = await post(
          { zip, miles },
          "/nearby",
          AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        );
        if (!controller.signal.aborted) setNear(response.stores || []);
      } catch (e) {
        if (!controller.signal.aborted) fail(describeError(e));
      } finally {
        if (!controller.signal.aborted) loading(false);
      }
    }, 220);
    return () => {
      clearTimeout(id);
      controller.abort();
    };
  }, [zip, miles, setNear, attempt]);
  const stores = (near ?? [])
    .filter((s) => r.shops.includes(s.shop) && r.routes.includes(s.shop === "target" ? "pickup" : "in-store"))
    .map((s) => ({ ...s, models: s.models.filter((m) => r.models.includes(m)) }))
    .filter((s) => s.models.length > 0);
  const visible = expanded ? stores : stores.filter((s, i) => i < 4 || r.stores.includes(s.key));
  return (
    <section className="ps-option" ref={ref} data-part="stores">
      <div className="ps-between">
        {heading ? <h3>Nearby stores</h3> : <span className="ps-small">ZIP and distance</span>}
        <span className="ps-small">
          Plus · {r.stores.length}/{maxPlaces}
        </span>
      </div>
      <div className="ps-zip">
        <input
          type="text"
          inputMode="numeric"
          autoComplete="postal-code"
          aria-label="ZIP code"
          placeholder="ZIP code"
          maxLength={5}
          value={r.zip}
          onChange={(e) => {
            const z = e.target.value.replace(/\D/g, "").slice(0, 5);
            if (z === r.zip) return;
            setNear(null);
            fail("");
            loading(false);
            show(false);
            set({ ...r, stores: [], zip: z });
          }}
        />
        <div>
          {([10, 25] as const).map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={r.miles === n}
              onClick={() => {
                if (miles === n) return;
                setNear(null);
                show(false);
                set({ ...r, stores: [], miles: n });
              }}
            >
              {n} mi
            </button>
          ))}
        </div>
      </div>
      {busy && (
        <span role="status" className="ps-small">
          Finding nearby stores…
        </span>
      )}
      {error && (
        <p role="alert" className="ps-error">
          {error}{" "}
          <button type="button" className="ps-link" onClick={() => retry((x) => x + 1)}>
            Retry
          </button>
        </p>
      )}
      {near && !busy && !stores.length && (
        <p className="ps-small" role="status">
          No stores for these models nearby. Try another ZIP or purchase option.
        </p>
      )}
      {near && !busy && canRemove && (!stores.length || r.stores.some((k) => !stores.some((s) => s.key === k))) && (
        <button
          type="button"
          className="ps-link"
          onClick={() => {
            const online = standardOnly(r);
            set({
              ...online,
              routes: [...new Set([...online.routes, "shipping" as const])],
              shops: online.shops.length ? online.shops : sellers.filter((s) => s !== "costco"),
            });
          }}
        >
          Use online alerts only
        </button>
      )}
      {visible.map((s) => {
        const picked = r.stores.includes(s.key);
        return (
          <Choice
            key={s.key}
            pressed={picked}
            disabled={!picked && r.stores.length >= maxPlaces}
            on={() => set({ ...r, stores: toggle(r.stores, s.key) })}
          >
            <span className="ps-copy">
              <b>
                {s.label} · {s.distance.toFixed(1)} mi
              </b>
              <small>{s.address}</small>
              <small>{s.models.map((m) => consoles[m].name).join(" · ")}</small>
            </span>
          </Choice>
        );
      })}
      {stores.length > 4 && (
        <button className="ps-link" type="button" onClick={() => show(!expanded)}>
          {expanded ? "Show less" : "All " + stores.length + " matching stores"}
        </button>
      )}
      {r.stores.some((k) => !stores.some((s) => s.key === k)) && near && (
        <button
          type="button"
          className="ps-link"
          onClick={() => set({ ...r, stores: r.stores.filter((k) => stores.some((s) => s.key === k)) })}
        >
          Remove stores that don’t match
        </button>
      )}
      {stores.length > 0 && (
        <p className="ps-small">
          Distance from ZIP center. Alerts cover only the selected stores and the models listed for each.
        </p>
      )}
    </section>
  );
}
/** One alert type on or off, with the retailer and stores that go with it. */
export function withRoute(r: Rules, k: Route): Rules {
  const use = toggle(r.routes, k);
  const shop = k === "queue" ? "best-buy" : k === "pickup" ? "target" : "costco";
  const shops =
    k !== "shipping" && use.includes(k) && !r.shops.includes(shop) ? ([...r.shops, shop] as Seller[]) : r.shops;
  return {
    ...r,
    shops,
    routes: use,
    stores: r.stores.filter((s) => !localRoute(k) || use.includes(k) || !s.startsWith(shop + "-")),
  };
}
/** One retailer on or off, with the alert types and stores that only it has. */
export function withRetailer(r: Rules, s: Seller): Rules {
  const shops = toggle(r.shops, s);
  const paths =
    s === "costco" && shops.includes(s) && !r.routes.includes("in-store")
      ? [...r.routes, "in-store" as const]
      : r.routes.filter(
          (k) =>
            shops.includes(s) ||
            !(
              (k === "in-store" && s === "costco") ||
              (k === "pickup" && s === "target") ||
              (k === "queue" && s === "best-buy")
            ),
        );
  return { ...r, shops, routes: paths, stores: r.stores.filter((k) => !k.startsWith(s + "-")) };
}
/** The retailers a member can tick: Costco only with in-store alerts. */
export const offeredSellers = (r: Rules) => sellers.filter((s) => s !== "costco" || r.routes.includes("in-store"));

// Each aspect is its own piece: the dashboard gives each one a folded row, `Choices` shows them together.
export function AlertTypes({
  r,
  set,
  standard = false,
  heading = true,
}: { standard?: boolean; heading?: boolean } & Props) {
  return (
    <section className="ps-option" data-part="types">
      {(heading || !standard) && (
        <div className="ps-between">
          {heading && <h3>Alert types</h3>}
          {!standard && <span className="ps-small">Local options · Plus</span>}
        </div>
      )}
      <div className="ps-grid-2">
        {routes
          .filter((k) => !standard || !localRoute(k))
          .map((k) => (
            <Choice key={k} on={() => set(withRoute(r, k))} pressed={r.routes.includes(k)}>
              <Icon name={k} size={17} />
              <span>{routeLabel[k]}</span>
            </Choice>
          ))}
      </div>
    </section>
  );
}
export function Retailers({ r, set, focus, heading = true }: { focus?: Seller; heading?: boolean } & Props) {
  const order = focus ? [focus, ...sellers.filter((s) => s !== focus)] : sellers;
  return (
    <section className="ps-option" data-part="retailers">
      <div className="ps-between">
        {heading ? <h3>Retailers</h3> : <span className="ps-small">Choose one or more</span>}
        <button type="button" className="ps-link" onClick={() => set({ ...r, shops: offeredSellers(r) })}>
          Select all
        </button>
      </div>
      <div className="ps-grid-2">
        {order
          .filter((s) => s !== "costco" || r.routes.includes("in-store"))
          .map((s) => (
            <Choice key={s} pressed={r.shops.includes(s)} on={() => set(withRetailer(r, s))}>
              <span>{shopNames[s]}</span>
            </Choice>
          ))}
      </div>
    </section>
  );
}
export function Choices({
  r,
  set,
  near,
  setNear,
  standard = false,
  focus,
  setup = false,
}: {
  near: Nearby[] | null;
  setNear: (n: Nearby[] | null) => void;
  standard?: boolean;
  focus?: Seller;
  setup?: boolean;
} & Props) {
  const local = r.routes.some(localRoute);
  return (
    <>
      <AlertTypes r={r} set={set} standard={standard} />
      <Retailers r={r} set={set} focus={focus} />
      {local && !standard && <Stores r={r} set={set} near={near} setNear={setNear} canRemove={setup} />}
      <section className="ps-option">
        <h3 className="mb-2">Price limit</h3>
        <PriceLimit r={r} set={set} />
      </section>
    </>
  );
}
export function optionError(r: Rules, near: Nearby[] | null, requireLocal = false) {
  if (!r.models.length) return "Select at least one console.";
  if (!r.routes.length || !r.shops.length) return "Choose an alert type and a retailer.";
  const local = r.routes.some(localRoute);
  if (requireLocal && !local) return "Choose pickup or in-store alerts for Plus.";
  if (local && (!/^\d{5}$/.test(r.zip) || !r.stores.length)) return "Select a store or turn off local alerts.";
  if (local && !near) return "Check the ZIP and nearby stores.";
  if (local && r.stores.some((k) => !near?.some((s) => s.key === k && s.models.some((m) => r.models.includes(m)))))
    return "Remove stores that don’t match your consoles.";
  if (
    local &&
    r.routes.some((k) => localRoute(k) && !r.stores.some((s) => s.startsWith(k === "pickup" ? "target-" : "costco-")))
  )
    return "Choose a store for each local option or turn it off.";
  if (!r.routes.includes("shipping") && !local) return "Choose shipping or a local option.";
  if (r.routes.includes("shipping") && !r.shops.some((s) => item(s, "pro").paths.includes("shipping")))
    return "Choose a shipping retailer.";
  if (r.routes.includes("queue") && !r.shops.includes("best-buy")) return "Choose Best Buy for online queue alerts.";
  return "";
}
export function trackOptions(r: Rules) {
  track("ps5_options_selected", {
    models: r.models.join(","),
    routes: r.routes.join(","),
    retailers: r.shops.join(","),
    stores: r.stores.length,
  });
}

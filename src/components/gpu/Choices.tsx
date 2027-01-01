"use client";
import type { ReactNode } from "react";
import {
  cards,
  label,
  models,
  money,
  routeLabel,
  routes,
  sellers,
  shopNames,
  type Model,
  type Route,
  type Seller,
} from "@/lib/gpu/catalog";
import { percentOf } from "@/lib/gpu/limits";
import type { Rules } from "@/lib/gpu/rules";
import { track } from "@/lib/track";
import { CardImage, Icon } from "./Bits";
import { PriceLimit, type PriceEdits } from "./Price";

// The member's editor in My graphics card alerts: the cards, then the price limit, alert types and retailers.
// The setup sheet asks for the cards and the price limit only (Setup.tsx).
type Props = { r: Rules; set: (r: Rules) => void };
function toggle<T>(items: T[], value: T) {
  return items.includes(value) ? items.filter((t) => t !== value) : [...items, value];
}
function Choice({
  on,
  pressed,
  children,
  className = "",
}: {
  on: () => void;
  pressed: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button type="button" onClick={on} aria-pressed={pressed} className={"ps-choice " + className}>
      {children}
      <span className="ps-tick">
        <Icon name="check" size={14} />
      </span>
    </button>
  );
}
export function Products({
  r,
  set,
  focus,
  keep = false,
}: {
  focus?: Model;
  /** The dashboard: one card always stays on, so there is nothing to clear. */
  keep?: boolean;
} & Props) {
  const order = focus ? [focus, ...models.filter((m) => m !== focus)] : models;
  const all = r.models.length === models.length;
  return (
    <div className="ps-selection">
      <div className="ps-between ps-step-label">
        <span>Choose one or more</span>
        {!(keep && all) && (
          <button type="button" className="ps-link" onClick={() => set({ ...r, models: all ? [] : [...models] })}>
            {all ? "Clear all" : "Select all"}
          </button>
        )}
      </div>
      {order.map((m) => (
        <Choice
          key={m}
          pressed={r.models.includes(m)}
          on={() => set({ ...r, models: toggle(r.models, m) })}
          className="ps-console-option"
        >
          <CardImage model={m} priority />
          <span className="ps-copy">
            <b>{label(m)}</b>
            <small>{cards[m].memory}</small>
            <span>{money(cards[m].msrp)}</span>
          </span>
        </Choice>
      ))}
    </div>
  );
}
// The online queue runs at Best Buy only: asking for it keeps Best Buy in, dropping Best Buy lets it go.
export function withRoute(r: Rules, k: Route): Rules {
  const use = toggle(r.routes, k);
  const shops: Seller[] =
    k === "queue" && use.includes(k) && !r.shops.includes("best-buy") ? [...r.shops, "best-buy"] : r.shops;
  return { ...r, shops, routes: use };
}
export function withRetailer(r: Rules, s: Seller): Rules {
  const shops = toggle(r.shops, s);
  return { ...r, shops, routes: r.routes.filter((k) => k !== "queue" || shops.includes("best-buy")) };
}
// Each aspect is its own piece: the dashboard gives each one a folded row, `Choices` shows them together.
export function AlertTypes({ r, set, heading = true }: { heading?: boolean } & Props) {
  return (
    <section className="ps-option" data-part="types">
      {heading && (
        <div className="ps-between">
          <h3>Alert types</h3>
        </div>
      )}
      <div className="ps-grid-2">
        {routes.map((k) => (
          <Choice key={k} on={() => set(withRoute(r, k))} pressed={r.routes.includes(k)}>
            <Icon name={k} size={17} />
            <span>{routeLabel[k]}</span>
          </Choice>
        ))}
      </div>
    </section>
  );
}
export function Retailers({ r, set, heading = true }: { heading?: boolean } & Props) {
  return (
    <section className="ps-option" data-part="retailers">
      <div className="ps-between">
        {heading ? <h3>Retailers</h3> : <span className="ps-small">Choose one or more</span>}
        <button type="button" className="ps-link" onClick={() => set({ ...r, shops: [...sellers] })}>
          Select all
        </button>
      </div>
      <div className="ps-grid-2">
        {sellers.map((s) => (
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
  edits,
  onEdits,
}: { edits?: PriceEdits; onEdits?: (edits: PriceEdits) => void } & Props) {
  return (
    <>
      <section className="ps-option">
        <h3 className="mb-2">Price limit</h3>
        <PriceLimit r={r} set={set} edits={edits} onEdits={onEdits} />
      </section>
      <AlertTypes r={r} set={set} />
      <Retailers r={r} set={set} />
    </>
  );
}
export function optionError(r: Rules) {
  if (!r.models.length) return "Select at least one card.";
  if (!r.routes.length || !r.shops.length) return "Choose an alert type and a retailer.";
  if (!r.routes.includes("shipping")) return "Keep shipping alerts on.";
  if (r.routes.includes("queue") && !r.shops.includes("best-buy")) return "Choose Best Buy for online queue alerts.";
  return "";
}
/** Each picked card's limit for the records: a percent over MSRP, "any", or "custom" for a typed amount. */
export function limitNames(r: Rules) {
  return r.models
    .map((m) => {
      const percent = percentOf(m, r.caps[m]);
      return percent === null ? "any" : (percent ?? "custom");
    })
    .join(",");
}
export function trackOptions(r: Rules) {
  track("gpu_options_selected", {
    models: r.models.join(","),
    routes: r.routes.join(","),
    retailers: r.shops.join(","),
    limits: limitNames(r),
  });
}

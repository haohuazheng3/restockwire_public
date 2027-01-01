"use client";
import type { ReactNode } from "react";
import { type Group, groupInfo, groups, label, shop } from "@/lib/gold/catalog";
import { listings } from "@/lib/gold/listings";
import type { Rules } from "@/lib/gold/rules";
import { GroupImage, Icon } from "./Bits";

// The member's editor in My gold alerts: the groups, then the price limit. The section has one retailer and one
// alert type, and the dashboard lists both: they are on for every member and a tap leaves them on.
type Props = { r: Rules; set: (r: Rules) => void };
function toggle<T>(items: T[], value: T) {
  return items.includes(value) ? items.filter((t) => t !== value) : [...items, value];
}
function Choice({ on, pressed, children, className = "" }: { on: () => void; pressed: boolean; children: ReactNode; className?: string }) {
  return (
    <button type="button" onClick={on} aria-pressed={pressed} className={"ps-choice " + className}>
      {children}
      <span className="ps-tick">
        <Icon name="check" size={14} />
      </span>
    </button>
  );
}
const listed = Object.fromEntries(groups.map((g) => [g, listings.filter((l) => l.group === g).length])) as Record<Group, number>;
export function Products({
  r,
  set,
  keep = false,
}: {
  /** The dashboard: one group always stays on, so there is nothing to clear. */
  keep?: boolean;
} & Props) {
  const all = r.groups.length === groups.length;
  return (
    <div className="ps-selection">
      <div className="ps-between ps-step-label">
        <span>Choose one or more</span>
        {!(keep && all) && (
          <button type="button" className="ps-link" onClick={() => set({ ...r, groups: all ? [] : [...groups] })}>
            {all ? "Clear all" : "Select all"}
          </button>
        )}
      </div>
      {groups.map((g) => (
        <Choice key={g} pressed={r.groups.includes(g)} on={() => set({ ...r, groups: toggle(r.groups, g) })} className="ps-console-option">
          <GroupImage group={g} priority />
          <span className="ps-copy">
            <b>{label(g)}</b>
            <small>{groupInfo[g].sizes}</small>
            <span>{listed[g]} listings</span>
          </span>
        </Choice>
      ))}
    </div>
  );
}
export const retailerName = shop;
export const alertType = "Online delivery from Costco.com";
/** Every retailer of the section: one. It is always on. */
export function Retailers({ onFixed }: { onFixed: () => void }) {
  return (
    <section className="ps-option" data-part="retailers">
      <div className="ps-grid-2">
        <Choice pressed on={onFixed}>
          <span>{retailerName}</span>
        </Choice>
      </div>
    </section>
  );
}
/** Every alert type of the section: one. It is always on. */
export function AlertTypes({ onFixed }: { onFixed: () => void }) {
  return (
    <section className="ps-option" data-part="types">
      <div className="ps-grid-2">
        <Choice pressed on={onFixed}>
          <Icon name="shipping" size={17} />
          <span>{alertType}</span>
        </Choice>
      </div>
    </section>
  );
}
export function optionError(r: Rules) {
  return r.groups.length ? "" : "Select at least one group.";
}

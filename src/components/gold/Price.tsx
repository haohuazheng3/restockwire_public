"use client";
import { useCallback, useId, useState, type CSSProperties } from "react";
import Image from "next/image";
import { choice } from "@/components/pokemon/PriceSlider";
import "@/components/pokemon/MaxPrice.css";
import { thumb } from "@/lib/gold/art";
import { type Group, groupInfo, groups, label, money, shop } from "@/lib/gold/catalog";
import { capOf, capShort, capWords, limitAt, percentOf, presets, sliderTop } from "@/lib/gold/limits";
import { type Base, shownWeights } from "@/lib/gold/match";
import type { Rules } from "@/lib/gold/rules";
import { track } from "@/lib/track";

// The price limit of the gold setup and of My gold alerts, drawn with the pieces of the other setups. A limit is a
// percent over Costco's lowest price for the same weight: five to tap, and a slider one level down. Where that
// lowest price is known the limit is shown in dollars.
export function GroupThumb({ group, small = false }: { group: Group; small?: boolean }) {
  return (
    <span
      className={
        "grid shrink-0 place-items-center overflow-hidden rounded-lg bg-white p-0.5 ring-1 ring-black/5 " +
        (small ? "size-10" : "size-12 sm:size-14")
      }
    >
      <Image alt="" src={thumb(group)} unoptimized width={64} height={64} className="size-full object-contain" />
    </span>
  );
}
function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className={"size-3.5 transition-transform motion-reduce:transition-none " + (open ? "rotate-180" : "")}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m5 8 5 5 5-5" />
    </svg>
  );
}
// The site's price slider (components/pokemon/PriceSlider.tsx) ends at +100%. Gold listings sit within a few
// percent of each other, so this one ends at the top of its own scale. The markup and the classes are the same.
function Slider({ name, base, percent, onChange }: { name: string; base: string; percent: number | null; onChange: (percent: number | null) => void }) {
  const top = sliderTop;
  const at = Math.min(top, Math.max(0, percent ?? 0));
  const status = percent === null ? "Any price" : "+" + percent + "%";
  const nudge = (up: boolean) => (
    <button
      type="button"
      className="grid size-10 shrink-0 place-items-center rounded-full bg-pane !text-accent shadow-sm disabled:opacity-45"
      aria-label={(up ? "Increase" : "Decrease") + " by 1% for " + name}
      disabled={up ? at >= top : at <= 0}
      onClick={() => onChange(at + (up ? 1 : -1))}
    >
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="size-4" aria-hidden>
        <path d="M3 10h14" />
        {up && <path d="M10 3v14" />}
      </svg>
    </button>
  );
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <strong className="text-sm font-semibold">{base}</strong>
          {percent !== null && (
            <span className="rounded-md bg-accent/10 px-1.5 py-0.5 text-sm font-semibold tabular-nums text-accent">{status}</span>
          )}
        </div>
        <button
          type="button"
          className={choice(percent === null)}
          aria-pressed={percent === null}
          aria-label={"Any price for " + name}
          onClick={() => onChange(null)}
        >
          {percent === null && <span aria-hidden>✓ </span>}Any price
        </button>
      </div>
      <div className="flex items-center gap-3 pt-1">
        {nudge(false)}
        <input
          type="range"
          min={0}
          max={top}
          step={1}
          value={at}
          className="pokemon-price-range"
          style={{ "--pct": at / top } as CSSProperties}
          aria-label={"Price increase for " + name}
          aria-valuetext={status}
          onClick={(event) => {
            // A tap where the handle already rests moves nothing, so the range reports no change. With any price it
            // still asks for that whole percent.
            if (percent === null && event.currentTarget.valueAsNumber === at) onChange(at);
          }}
          onKeyDown={(event) => {
            if (percent !== null) return;
            if (["Home", "ArrowLeft", "ArrowDown"].includes(event.key)) onChange(0);
          }}
          onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
        />
        {nudge(true)}
      </div>
      <div className="mx-10 -mt-1 flex justify-between gap-1 text-xs tabular-nums text-ink-2 max-[359px]:text-[11px]">
        {[0, 1, 2, 3, 4].map((quarter) => {
          const mark = (top * quarter) / 4;
          return (
            <button
              type="button"
              key={mark}
              className={"min-h-7 min-w-6 " + (mark === percent ? "!font-semibold !text-accent" : "hover:!text-accent")}
              aria-label={mark ? mark + "% over the lowest price for " + name : "Lowest price for " + name}
              onClick={() => onChange(mark)}
            >
              {mark > 0 ? "+" : ""}
              {mark}%
            </button>
          );
        })}
      </div>
    </div>
  );
}
/** The limit of a group in a few words: in dollars for its most common weight when Costco's lowest price is known. */
export function limitWords(g: Group, cap: number, base: Base) {
  const w = shownWeights(g, base)[0];
  return capWords(cap, w?.low, w?.name);
}
export function PriceLimit({ r, set, base = {} }: { r: Rules; set: (r: Rules) => void; base?: Base }) {
  const id = useId();
  const [shown, show] = useState<Partial<Record<Group, boolean>>>({});
  const selected = groups.filter((g) => !r.groups.length || r.groups.includes(g));
  // Called once, when the slider opens: the box is brought into the part of the sheet on screen.
  const reveal = useCallback((box: HTMLDivElement | null) => {
    box?.scrollIntoView({ block: "nearest" });
  }, []);
  const one = (g: Group, cap: number) => set({ ...r, caps: { ...r.caps, [g]: cap } });
  return (
    <div className="space-y-2">
      <p className="text-xs leading-5 text-ink-2">
        <span className="font-medium text-ink">Alerts at or under this price</span> · Over {shop}’s lowest for the same
        weight
      </p>
      <ul className="grid gap-2.5">
        {selected.map((g) => {
          const cap = r.caps[g];
          const custom = !presets.some(({ percent }) => capOf(percent) === cap);
          const open = !!shown[g];
          const box = id + g;
          const sizes = shownWeights(g, base);
          return (
            <li key={g} data-group={g} className="min-w-0 space-y-1.5">
              <button
                type="button"
                aria-expanded={open}
                aria-controls={box}
                className="flex min-h-12 w-full min-w-0 items-center justify-between gap-3 py-1 text-start"
                onClick={() => show({ ...shown, [g]: !open })}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <GroupThumb group={g} small />
                  <span className="min-w-0">
                    <strong className="block text-sm font-semibold text-ink">{label(g)}</strong>
                    <span className="block text-xs leading-5 font-normal text-ink-2">
                      {sizes[0] ? sizes[0].name + " from " + money(sizes[0].low) + " today" : groupInfo[g].sizes}
                    </span>
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs">
                  <span className="font-semibold tabular-nums text-ink">{limitWords(g, cap, base)}</span>
                  <span className="flex items-center gap-1 font-medium text-accent">
                    {custom ? "Custom" : "Customize"}
                    <Chevron open={open} />
                  </span>
                </span>
              </button>
              <div role="group" aria-label={"Price limit for " + label(g)} className="grid grid-cols-5 gap-1 rounded-2xl bg-[var(--fill-1)] p-1">
                {presets.map(({ percent, label: name }) => {
                  const on = capOf(percent) === cap;
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={on}
                      aria-label={percent === null ? "Any price" : percent === 0 ? "Lowest price only" : undefined}
                      className={
                        "min-h-11 rounded-xl px-0.5 !text-[13px] leading-4 !font-semibold disabled:opacity-60 " +
                        (on ? "bg-pane !text-accent shadow-sm" : "!text-ink-2 hover:bg-pane/60")
                      }
                      onClick={() => {
                        track("gold_price_preset", { group: g, limit: percent ?? "any" });
                        one(g, capOf(percent));
                      }}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
              {open && (
                <div id={box} ref={reveal} className="w-full min-w-0 rounded-2xl bg-[var(--fill-1)] px-3 py-2.5 sm:px-4">
                  <Slider
                    name={label(g)}
                    base={"Over " + shop + "’s lowest"}
                    percent={percentOf(cap) === null ? null : Math.min(sliderTop, percentOf(cap)!)}
                    onChange={(percent) => one(g, capOf(percent))}
                  />
                  {sizes.length > 0 && cap < capOf(null) && (
                    <p className="pt-1 text-xs leading-5 text-ink-2">
                      {capShort(cap)} today:{" "}
                      {sizes
                        .slice(0, 4)
                        .sort((a, b) => a.grams - b.grams)
                        .map((w) => w.name + " up to " + money(limitAt(w.low, cap)))
                        .join(" · ")}
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

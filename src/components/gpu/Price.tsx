"use client";
import { useCallback, useId, useState, type CSSProperties } from "react";
import Image from "next/image";
import { choice } from "@/components/pokemon/PriceSlider";
import "@/components/pokemon/MaxPrice.css";
import { thumb } from "@/lib/gpu/art";
import { cards, label, models, money, type Model } from "@/lib/gpu/catalog";
import { anyPrice, capAt, capText, lowestPrice, parseCap, percentOf, presets } from "@/lib/gpu/limits";
import type { Rules } from "@/lib/gpu/rules";
import { track } from "@/lib/track";

// The price limit of the graphics card setup and of My graphics card alerts, drawn with the pieces of the PS5 one.
// Each card has its own five limits to tap (street prices sit at a different distance from NVIDIA's price for each
// card), and an exact amount one level down.
export type PriceEdits = Partial<Record<Model, string>>;
export const invalidPrice = (selected: Model[], edits: PriceEdits) =>
  selected.some((m) => edits[m] !== undefined && parseCap(edits[m]!) === null);
const plain = (cents: number) => "$" + (cents / 100).toFixed(2);
/** The words of a limit: a ceiling for the card's price at the retailer. */
export const ceiling = (cents: number) => (cents >= anyPrice ? "Any price" : "Up to " + money(cents));
/** The highest percent a card's slider reaches: its own top limit. */
export const sliderTop = (model: Model) => Math.max(...presets(model).map((p) => p.percent ?? 0));

export function CardThumb({ model, small = false }: { model: Model; small?: boolean }) {
  return (
    <span
      className={
        "grid shrink-0 place-items-center overflow-hidden rounded-lg bg-white p-1 ring-1 ring-black/5 " +
        (small ? "size-10" : "size-12 sm:size-14")
      }
    >
      <Image alt="" src={thumb(model)} unoptimized width={64} height={64} className="size-full object-contain" />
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
// The site's price slider (components/pokemon/PriceSlider.tsx) ends at +100%. An RTX 5090 sells far above that, so
// this one takes its top from the card. The markup and the classes are the same.
function Slider({
  name,
  base,
  percent,
  near,
  amount,
  top,
  onChange,
}: {
  name: string;
  base: string;
  /** A whole percent, null for any price, undefined for an amount typed by hand. */
  percent: number | null | undefined;
  /** Where a typed amount sits on the track. */
  near: number;
  amount?: number;
  top: number;
  onChange: (percent: number | null) => void;
}) {
  const at = Math.min(top, Math.max(0, percent ?? near));
  const status =
    percent === null
      ? "Any price"
      : percent === undefined
        ? amount
          ? "Exact price"
          : "Check price"
        : "+" + percent + "%";
  const nudge = (up: boolean) => (
    <button
      type="button"
      className="grid size-10 shrink-0 place-items-center rounded-full bg-pane !text-accent shadow-sm disabled:opacity-45"
      aria-label={(up ? "Increase" : "Decrease") + " by 1% for " + name}
      disabled={up ? at >= top : at <= 0}
      onClick={() => onChange(at + (up ? 1 : -1))}
    >
      <svg
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        className="size-4"
        aria-hidden
      >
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
            <span className="rounded-md bg-accent/10 px-1.5 py-0.5 text-sm font-semibold tabular-nums text-accent">
              {status}
            </span>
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
          aria-valuetext={status + (amount ? ", up to " + plain(amount) : "")}
          onClick={(event) => {
            // A tap where the handle already rests moves nothing, so the range reports no change. With any price
            // or a typed amount it still asks for that whole percent.
            if (percent == null && event.currentTarget.valueAsNumber === at) onChange(at);
          }}
          onKeyDown={(event) => {
            if (percent != null) return;
            if (at === 0 && ["Home", "ArrowLeft", "ArrowDown"].includes(event.key)) onChange(0);
            if (at === top && ["End", "ArrowRight", "ArrowUp"].includes(event.key)) onChange(top);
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
              aria-label={mark ? mark + "% above MSRP for " + name : "MSRP for " + name}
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
export function PriceLimit({
  r,
  set,
  edits: held,
  onEdits,
}: {
  r: Rules;
  set: (r: Rules) => void;
  edits?: PriceEdits;
  onEdits?: (edits: PriceEdits) => void;
}) {
  const id = useId();
  const [own, keep] = useState<PriceEdits>({});
  const [shown, show] = useState<Partial<Record<Model, boolean>>>({});
  const edits = held ?? own;
  const write = onEdits ?? keep;
  const selected = models.filter((m) => !r.models.length || r.models.includes(m));
  // Called once, when an exact price opens: the box is brought into the part of the sheet on screen.
  const reveal = useCallback((box: HTMLDivElement | null) => {
    box?.scrollIntoView({ block: "nearest" });
  }, []);
  function one(model: Model, cents: number, text?: string) {
    const next = { ...edits };
    if (text === undefined) delete next[model];
    else next[model] = text;
    write(next);
    set({ ...r, caps: { ...r.caps, [model]: cents } });
  }
  return (
    <div className="space-y-2">
      <p className="text-xs leading-5 text-ink-2">
        <span className="font-medium text-ink">Alerts at or under this price</span> · Before tax &amp; shipping
      </p>
      <ul className="grid gap-2.5">
        {selected.map((m) => {
          const cents = r.caps[m];
          const value = edits[m] ?? capText(cents);
          const invalid = parseCap(value) === null;
          const limits = presets(m);
          const custom = !limits.some(({ percent }) => capAt(m, percent) === cents);
          // A price that needs correcting is never folded away.
          const open = !!shown[m] || invalid;
          const box = id + m;
          return (
            <li key={m} data-card={m} className="min-w-0 space-y-1.5">
              <button
                type="button"
                aria-expanded={open}
                aria-controls={box}
                className="flex min-h-12 w-full min-w-0 items-center justify-between gap-3 py-1 text-start"
                onClick={() => show({ ...shown, [m]: !open })}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <CardThumb model={m} small />
                  <span className="min-w-0">
                    <strong className="block text-sm font-semibold text-ink">{label(m)}</strong>
                    <span className="block text-xs leading-5 font-normal text-ink-2">MSRP {money(cards[m].msrp)}</span>
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs">
                  <span className={"font-semibold tabular-nums " + (invalid ? "text-bad" : "text-ink")}>
                    {invalid ? "Check price" : ceiling(cents)}
                  </span>
                  <span className="flex items-center gap-1 font-medium text-accent">
                    {custom ? "Custom" : "Customize"}
                    <Chevron open={open} />
                  </span>
                </span>
              </button>
              <div
                role="group"
                aria-label={"Price limit for " + label(m)}
                className="grid grid-cols-5 gap-1 rounded-2xl bg-[var(--fill-1)] p-1"
              >
                {limits.map(({ percent, label: name }) => {
                  const on = !invalid && capAt(m, percent) === cents;
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={on}
                      aria-label={percent === null ? "Any price" : undefined}
                      className={
                        "min-h-11 rounded-xl px-0.5 !text-[13px] leading-4 !font-semibold disabled:opacity-60 " +
                        (on ? "bg-pane !text-accent shadow-sm" : "!text-ink-2 hover:bg-pane/60")
                      }
                      onClick={() => {
                        track("gpu_price_preset", { model: m, limit: percent ?? "any" });
                        one(m, capAt(m, percent));
                      }}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
              {open && (
                <div
                  id={box}
                  ref={reveal}
                  className="w-full min-w-0 rounded-2xl bg-[var(--fill-1)] px-3 py-2.5 sm:px-4"
                >
                  <Slider
                    name={label(m)}
                    base={"MSRP " + money(cards[m].msrp)}
                    percent={invalid ? undefined : percentOf(m, cents)}
                    near={Math.round(((cents - cards[m].msrp) * 100) / cards[m].msrp)}
                    amount={invalid || cents >= anyPrice ? undefined : cents}
                    top={sliderTop(m)}
                    onChange={(percent) => one(m, capAt(m, percent))}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-1">
                    <label className="flex items-center gap-2 text-xs text-ink-2">
                      <span>Max price</span>
                      <span
                        className={
                          "flex items-center gap-1 rounded-xl border bg-pane px-2.5 py-2 text-base focus-within:ring-2 focus-within:ring-accent " +
                          (invalid ? "border-bad" : "border-line")
                        }
                      >
                        $
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={"Maximum price in USD for " + label(m)}
                          placeholder="Any"
                          autoComplete="off"
                          value={value}
                          aria-invalid={invalid}
                          className="w-24 scroll-my-36 bg-transparent tabular-nums text-ink !outline-none"
                          onChange={(e) => one(m, parseCap(e.target.value) ?? cents, e.target.value)}
                        />
                      </span>
                    </label>
                  </div>
                  {invalid && (
                    <p role="alert" className="mt-1 text-xs text-bad">
                      Use {plain(lowestPrice)} to {plain(anyPrice - 1)}.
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

"use client";
import { useState, type SyntheticEvent } from "react";
import Image from "next/image";
import { Slider } from "@/components/pokemon/PriceSlider";
import { thumb } from "@/lib/ps5/art";
import { consoles, label, models, money, type Model } from "@/lib/ps5/catalog";
import { anyPrice, capAt, capLabel, capText, parseCap, percentOf, presets } from "@/lib/ps5/limits";
import type { Rules } from "@/lib/ps5/rules";
import { track } from "@/lib/track";

// The price limit of the PS5 setup and of My PS5 alerts, drawn as the Pokémon setup draws its own:
// five limits to tap for every console, and an exact amount per console one level down.
export type PriceEdits = Partial<Record<Model, string>>;
export const invalidPrice = (selected: Model[], edits: PriceEdits) =>
  selected.some((m) => edits[m] !== undefined && parseCap(edits[m]!) === null);

export function ConsoleThumb({ model, small = false }: { model: Model; small?: boolean }) {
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
function Chevron() {
  return (
    <svg
      viewBox="0 0 20 20"
      className="size-4 shrink-0 text-ink-2"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m5 8 5 5 5-5" />
    </svg>
  );
}
function reveal(event: SyntheticEvent<HTMLDetailsElement>) {
  if (event.currentTarget.open) event.currentTarget.scrollIntoView({ block: "nearest" });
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
  const [own, keep] = useState<PriceEdits>({});
  const edits = held ?? own;
  const write = onEdits ?? keep;
  const selected = models.filter((m) => !r.models.length || r.models.includes(m));
  const multi = selected.length > 1;
  // The limit most of the picked consoles follow. The rest count as custom prices.
  const [shared, share] = useState<number | null>(() => {
    const found = selected.map((m) => percentOf(m, r.caps[m])).filter((p) => p !== undefined);
    const times = (p: number | null) => found.filter((q) => q === p).length;
    return found.reduce<number | null>((best, p) => (times(p) > times(best) ? p : best), found[0] ?? 0);
  });
  const custom = selected.filter((m) => r.caps[m] !== capAt(m, shared));
  const uniform = !custom.length;
  const only = multi ? undefined : selected[0];
  const summary = !uniform
    ? custom.length +
      (custom.length === 1 ? " custom price" : " custom prices") +
      " set · Tap a limit to apply it to all"
    : shared === null
      ? "Alerts at any price"
      : only
        ? "Up to " + money(capAt(only, shared)) + " · MSRP " + money(consoles[only].msrp)
        : shared
          ? "Up to " + shared + "% above MSRP on each console"
          : "At or below MSRP on each console";
  function all(percent: number | null) {
    share(percent);
    write({});
    set({
      ...r,
      caps: { disc: capAt("disc", percent), digital: capAt("digital", percent), pro: capAt("pro", percent) },
    });
  }
  function one(model: Model, cents: number, text?: string) {
    const next = { ...edits };
    if (text === undefined) delete next[model];
    else next[model] = text;
    write(next);
    set({ ...r, caps: { ...r.caps, [model]: cents } });
  }
  return (
    <>
      <div className="space-y-1.5">
        <div
          role="group"
          aria-label={"Price limit for " + (multi ? "all consoles" : "this console")}
          className="grid grid-cols-5 gap-1 rounded-2xl bg-[var(--fill-1)] p-1"
        >
          {presets.map(({ percent, label: name }) => {
            const on = uniform && shared === percent;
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
                  track("ps5_price_preset", { limit: percent ?? "any" });
                  all(percent);
                }}
              >
                {name}
              </button>
            );
          })}
        </div>
        <p className="text-xs leading-5 text-ink-2" aria-live="polite">
          <span className="font-medium text-ink">{summary}</span> · Before tax &amp; shipping
        </p>
        {r.stores.some((key) => key.startsWith("costco-")) && (
          <p className="text-xs leading-5 text-ink-2">Costco warehouse alerts have no price check.</p>
        )}
      </div>
      <details className="group/individual">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-accent [&::-webkit-details-marker]:hidden">
          {multi ? "Set a price per console" : "Set an exact price"}
          <span className="me-auto text-xs font-normal text-ink-2">
            {custom.length ? custom.length + " custom" : multi ? selected.length + " consoles" : ""}
          </span>
          <span className="transition-transform group-open/individual:rotate-180">
            <Chevron />
          </span>
        </summary>
        <ul className="divide-y divide-line">
          {selected.map((m) => {
            const cents = r.caps[m];
            const value = edits[m] ?? capText(cents);
            const invalid = parseCap(value) === null;
            const product = (
              <span className="flex min-w-0 items-center gap-2.5">
                <ConsoleThumb model={m} small />
                <span className="min-w-0">
                  <strong className="block text-sm font-semibold">{label(m)}</strong>
                  <span className="block text-xs leading-5 text-ink-2">{consoles[m].drive}</span>
                </span>
              </span>
            );
            const limit = (
              <div className="w-full min-w-0 rounded-2xl bg-[var(--fill-1)] px-3 py-2.5 sm:px-4">
                <Slider
                  name={label(m)}
                  label={"MSRP " + money(consoles[m].msrp)}
                  percent={invalid ? undefined : percentOf(m, cents)}
                  amount={invalid || cents >= anyPrice ? undefined : cents}
                  onChange={(percent) => one(m, capAt(m, percent))}
                />
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-1">
                  <label className="flex items-center gap-2 text-xs text-ink-2">
                    <span>
                      Max price{!multi && <span className="block text-[11px]">Before tax &amp; shipping</span>}
                    </span>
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
                        className="w-20 scroll-my-36 bg-transparent tabular-nums text-ink !outline-none"
                        onChange={(e) => one(m, parseCap(e.target.value) ?? cents, e.target.value)}
                      />
                    </span>
                  </label>
                </div>
                {invalid && (
                  <p role="alert" className="mt-1 text-xs text-bad">
                    Use $100.00 to $1999.99.
                  </p>
                )}
                {multi && custom.includes(m) && (
                  <button
                    type="button"
                    className="mt-1 min-h-9 !text-sm !font-medium !text-accent"
                    aria-label={"Use shared limit for " + label(m)}
                    onClick={() => one(m, capAt(m, shared))}
                  >
                    Use shared limit · {capLabel(capAt(m, shared))}
                  </button>
                )}
              </div>
            );
            return (
              <li key={m} className="py-2 first:pt-0 last:pb-0">
                {multi ? (
                  <details className="group/price" onToggle={reveal}>
                    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-1 group-open/price:mb-2 [&::-webkit-details-marker]:hidden">
                      {product}
                      <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs">
                        <span className={"font-semibold tabular-nums " + (invalid ? "text-bad" : "text-ink")}>
                          {invalid ? "Check price" : capLabel(cents)}
                        </span>
                        <span className="flex items-center gap-1 text-accent">
                          {custom.includes(m) ? "Custom" : "Customize"}
                          <svg
                            aria-hidden
                            viewBox="0 0 20 20"
                            className="size-3.5 transition-transform group-open/price:rotate-180"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="m5 8 5 5 5-5" />
                          </svg>
                        </span>
                      </span>
                    </summary>
                    {limit}
                  </details>
                ) : (
                  <div className="space-y-2">
                    {product}
                    {limit}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </details>
    </>
  );
}

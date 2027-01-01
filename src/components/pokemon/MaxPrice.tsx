import { useId, type SyntheticEvent } from "react";
import { parsePrice, priceText } from "@/lib/pokemon/options";
import { percentAt, priceAt, priceBase, type PriceControls } from "@/lib/pokemon/priceLimits";
import { priceGuide, priceGuidePath } from "@/lib/pokemon/prices";
import { track } from "@/lib/track";
import { Slider, choice } from "./PriceSlider";

type PriceProps = { controls: PriceControls; disabled?: boolean };

export function revealPrice(event: SyntheticEvent<HTMLDetailsElement>) {
  const panel = event.currentTarget;
  if (panel.open) panel.scrollIntoView({ block: "nearest" });
}

export function MaxPriceHelp({ ids, controls, disabled }: PriceProps & { ids: string[] }) {
  const { multi, linked, eligible, custom, rule, setShared } = controls;
  const all = linked.length === eligible.length && eligible.length === ids.length;
  const tin = eligible.some((id) => priceGuide(id).kind === "variant");
  if (!multi && eligible.length === ids.length) return null;
  return (
    <div className="space-y-2 text-xs text-ink-2">
      {multi && (
        <div className="rounded-2xl bg-[var(--fill-1)] px-3 py-2.5 text-ink sm:px-4">
          <Slider name="all products" label={all ? "All " + linked.length + " products" :
            !linked.length ? "Shared limit" : linked.length + (linked.length === 1 ? " linked product" : " linked products")}
            zeroLabel={rule.packs ? "Use base prices" : all ? "Use MSRP for all" : "Use MSRP where available"}
            percent={rule.percent} disabled={disabled} onChange={(pct) => controls.change(setShared(pct))} />
          <div className="mt-1 flex min-h-8 flex-wrap items-center justify-between gap-x-2 border-t border-line pt-1 text-xs text-ink-2">
            <span>0% = {rule.packs ? "base price" : "MSRP"} · Before tax &amp; shipping</span>
            {custom.some((id) => rule.percent === null || priceBase(id, rule.packs)) && (
              <button type="button" className="min-h-9 !font-medium !text-accent" disabled={disabled}
                onClick={() => controls.change(setShared(rule.percent, true))}>Apply to all</button>
            )}
          </div>
          {tin && !rule.packs && <p className="py-1 text-xs text-ink-2">Choose 4 or 5 packs under Tin to include it.</p>}
        </div>
      )}
      {eligible.length < ids.length && <p>Costco doesn’t report live prices. Check before buying.</p>}
    </div>
  );
}

const presets: { percent: number | null; label: string }[] = [
  { percent: 0, label: "MSRP" }, { percent: 10, label: "+10%" }, { percent: 25, label: "+25%" },
  { percent: 50, label: "+50%" }, { percent: null, label: "Any" },
];

// Setup offers a few limits to tap, applied to every product with a known
// base price. Exact amounts stay one level down, with each product.
export function PricePresets({ ids, controls, disabled }: PriceProps & { ids: string[] }) {
  const { eligible, custom, linked, rule, setShared } = controls;
  const stockOnly = eligible.length < ids.length &&
    <p className="text-xs leading-5 text-ink-2">Costco doesn’t report live prices. Check before buying.</p>;
  if (!eligible.length) return stockOnly || null;
  const uniform = !custom.length;
  const base = linked.length === 1 && eligible.length === 1 ? priceBase(linked[0], rule.packs) : undefined;
  const word = rule.packs ? "base price" : "MSRP";
  const summary = !uniform
    ? custom.length + (custom.length === 1 ? " custom price" : " custom prices") + " set · Tap a limit to apply it to all"
    : rule.percent === null ? "Alerts at any price"
    : base ? "Up to $" + priceText(priceAt(base, rule.percent)) + " · " + (rule.packs ? "Base" : "MSRP") + " $" + priceText(base)
    : rule.percent ? "Up to " + rule.percent + "% above " + word + (eligible.length > 1 ? " on each product" : "")
    : "At or below " + word + (eligible.length > 1 ? " on each product" : "");
  return (
    <div className="space-y-1.5">
      <div role="group" aria-label={"Price limit for " + (eligible.length > 1 ? "all products" : "this product")}
        className="grid grid-cols-5 gap-1 rounded-2xl bg-[var(--fill-1)] p-1">
        {presets.map(({ percent, label }) => {
          const on = uniform && rule.percent === percent;
          return (
            <button key={label} type="button" aria-pressed={on} disabled={disabled} aria-label={percent === null ? "Any price" : undefined}
              className={"min-h-11 rounded-xl px-0.5 !text-[13px] leading-4 !font-semibold disabled:opacity-60 " +
                (on ? "bg-pane !text-accent shadow-sm" : "!text-ink-2 hover:bg-pane/60")}
              onClick={() => {
                track("pokemon_price_preset", { limit: percent ?? "any" });
                controls.change(setShared(percent, true));
              }}>
              {label}
            </button>
          );
        })}
      </div>
      <p className="text-xs leading-5 text-ink-2" aria-live="polite">
        <span className="font-medium text-ink">{summary}</span> · Before tax &amp; shipping
      </p>
      {eligible.some((id) => priceGuide(id).kind === "variant") && !rule.packs &&
        <p className="text-xs leading-5 text-ink-2">Choose 4 or 5 packs for the Tin below to include it.</p>}
      {stockOnly}
    </div>
  );
}

export function PriceSummary({ value, custom }: { value: string; custom: boolean }) {
  const amount = parsePrice(value);
  return (
    <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs">
      <span className={"font-semibold tabular-nums " + (amount === null ? "text-bad" : "text-ink")}>
        {amount === null ? "Check price" : amount ? "$" + priceText(amount) : "Any price"}
      </span>
      <span className="flex items-center gap-1 text-accent">
        {custom ? "Custom" : "Customize"}
        <svg aria-hidden viewBox="0 0 20 20" className="size-3.5 transition-transform group-open/price:rotate-180"
          fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="m5 8 5 5 5-5" />
        </svg>
      </span>
    </span>
  );
}

export function MaxPrice({
  productId, product, value, controls, disabled,
}: PriceProps & { productId: string; product: string; value: string }) {
  const id = useId();
  const { rule, multi, custom, eligible, edit, link, choosePacks } = controls;
  if (!eligible.includes(productId)) return null;
  const current = parsePrice(value);
  const invalid = current === null;
  const guide = priceGuide(productId);
  const base = priceBase(productId, rule.packs);
  const pct = current === undefined ? null : base && current ? percentAt(base, current) : undefined;
  const isCustom = multi && custom.includes(productId);
  return (
    <div className="w-full min-w-0 rounded-2xl bg-[var(--fill-1)] px-3 py-2.5 sm:px-4">
      {guide.kind === "variant" && (
        <div className="space-y-2 pb-2">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label={"Base price for " + product}>
            {([4, 5] as const).map((packs) => (
              <button type="button" key={packs} className={choice(rule.packs === packs)}
                aria-pressed={rule.packs === packs} disabled={disabled} onClick={() => controls.change(choosePacks(productId, packs))}>
                {packs} packs ${priceText(priceBase(productId, packs))}
              </button>
            ))}
          </div>
          <p className="text-xs leading-4 text-ink-2">5 packs use Target’s price. One limit applies across sizes and stores.</p>
        </div>
      )}
      {base && (
        <Slider name={product} label={(guide.kind === "variant" ? "Base $" : "MSRP $") + priceText(base)}
          percent={pct} amount={current ?? undefined} disabled={disabled}
          onChange={(percent) => controls.change(edit(productId, priceText(percent === null ? undefined : priceAt(base, percent))))} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-1">
        <label className="flex items-center gap-2 text-xs text-ink-2">
          <span>Max price{!multi && <span className="block text-[11px]">Before tax &amp; shipping</span>}</span>
          <span className={"flex items-center gap-1 rounded-xl border bg-pane px-2.5 py-2 text-base focus-within:ring-2 focus-within:ring-accent " +
            (invalid ? "border-bad" : "border-line")}>
            $
            <input type="text" inputMode="decimal" aria-label={"Maximum price in USD for " + product}
              placeholder="Any" autoComplete="off" value={value} disabled={disabled}
              aria-invalid={invalid} aria-describedby={invalid ? id : undefined}
              className="w-20 scroll-my-36 bg-transparent tabular-nums text-ink !outline-none"
              onChange={(e) => controls.change(edit(productId, e.target.value))} />
          </span>
        </label>
        <a href={priceGuidePath + "#" + productId} target="_blank" rel="noopener noreferrer"
          className="py-2 text-xs text-accent" aria-label={"Check price source for " + product}>Source ↗</a>
      </div>
      {invalid && <p id={id} role="alert" className="mt-1 text-xs text-bad">Use $0.01 to $9999.99.</p>}
      {isCustom && base && (
        <button type="button" className="mt-1 min-h-9 !text-sm !font-medium !text-accent" disabled={disabled}
          aria-label={"Use shared limit for " + product} onClick={() => controls.change(link(productId))}>
          Use shared limit · {rule.percent === null ? "Any price" : "$" + priceText(priceAt(base, rule.percent))}
        </button>
      )}
    </div>
  );
}

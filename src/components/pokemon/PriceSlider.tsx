import type { CSSProperties } from "react";
import "./MaxPrice.css";

// One slider for every price limit on the site: a percent over a base price, or any price.
// It knows no catalogue, so the PS5 setup draws the same control as the Pokémon one.
const smallButton = "min-h-9 rounded-full px-3 !text-xs !font-medium disabled:opacity-60";
export const choice = (selected: boolean) =>
  smallButton + (selected ? " bg-pane !text-accent shadow-sm" : " !text-ink-2 hover:bg-pane/70");
const dollars = (cents: number) => (cents / 100).toFixed(2);

export function Slider({
  name, label, percent, amount, disabled, onChange, zeroLabel,
}: {
  name: string;
  label: string;
  percent: number | null | undefined;
  amount?: number;
  zeroLabel?: string;
  disabled?: boolean;
  onChange: (percent: number | null) => void;
}) {
  const value = percent ?? 0;
  const status = percent === null ? "Any price" : percent === undefined ? amount ? "Exact price" : "Check price" : "+" + percent + "%";
  const nudge = (up: boolean) => (
    <button type="button" className="grid size-10 shrink-0 place-items-center rounded-full bg-pane !text-accent shadow-sm disabled:opacity-45"
      aria-label={(up ? "Increase" : "Decrease") + " by 1% for " + name}
      disabled={disabled || (up ? value === 100 : value === 0)} onClick={() => onChange(value + (up ? 1 : -1))}>
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="size-4" aria-hidden>
        <path d="M3 10h14" />{up && <path d="M10 3v14" />}
      </svg>
    </button>
  );
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <strong className="text-sm font-semibold">{label}</strong>
          {percent !== null && <span className="rounded-md bg-accent/10 px-1.5 py-0.5 text-sm font-semibold tabular-nums text-accent">{status}</span>}
        </div>
        <button type="button" className={choice(percent === null)} aria-pressed={percent === null}
          aria-label={"Any price for " + name} disabled={disabled} onClick={() => onChange(null)}>
          {percent === null && <span aria-hidden>✓ </span>}Any price
        </button>
      </div>
      <div className="flex items-center gap-3 pt-1">
        {nudge(false)}
        <input type="range" min={0} max={100} step={1} value={value} disabled={disabled}
          className="pokemon-price-range" style={{ "--pct": value / 100 } as CSSProperties}
          aria-label={"Price increase for " + name}
          aria-valuetext={status + (amount ? ", up to $" + dollars(amount) : "")}
          onClick={(event) => {
            // Selecting the left endpoint from Any price doesn't change the
            // native range value. It still explicitly sets a 0% premium.
            if (percent == null && event.currentTarget.valueAsNumber === 0) onChange(0);
          }}
          onKeyDown={(event) => {
            if (percent == null && ["Home", "ArrowLeft", "ArrowDown"].includes(event.key)) onChange(0);
          }}
          onChange={(e) => onChange(e.currentTarget.valueAsNumber)} />
        {nudge(true)}
      </div>
      <div className="mx-10 -mt-1 flex justify-between gap-1 text-xs tabular-nums text-ink-2">
        {[0, 25, 50, 75, 100].map((pct) => (
          <button type="button" key={pct} className={"min-h-7 min-w-6 " + (pct === percent ? "!font-semibold !text-accent" : "hover:!text-accent")}
            aria-label={pct === 0 && zeroLabel ? zeroLabel : pct + "% above base price for " + name} disabled={disabled} onClick={() => onChange(pct)}>
            {pct > 0 ? "+" : ""}{pct}%
          </button>
        ))}
      </div>
    </div>
  );
}

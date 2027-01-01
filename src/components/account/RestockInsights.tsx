/**
 * The three folded rows a member's Pokémon, PS5 or graphics card dashboard shows under their alerts (owner,
 * 2026-12-31): what to have ready, when restocks land and how long one lasts. There are many retailers here, so each
 * row speaks of one retailer at a time, and it does so with a drawing first: an hour chart, a weekday strip, a length
 * bar. A retailer with nothing on record has no row; a module with no rows is not drawn.
 */
import type { ReactNode } from "react";
import { Section } from "@/components/alerts/Section";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { DASHBOARD_GROUP } from "@/lib/dashboard";
import {
  BAND_LABELS,
  dayText,
  easternOf,
  hourText,
  spanOf,
  spanText,
  type Guide,
  type Insights,
  type ShopShape,
} from "@/lib/memberRestocks";
import { FoldedRowSkeleton } from "./FoldedRowSkeleton";
import { BoltIcon, ClockIcon, HourglassIcon } from "./icons";
import { ShopTabs } from "./ShopTabs";

const count = (n: number, one: string) => n.toLocaleString("en-US") + " " + one + (n === 1 ? "" : "s");
const LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const TICKS: Record<number, string> = { 0: "12a", 6: "6a", 12: "12p", 18: "6p" };
/** Hot to calm: gone within a minute, within five, within the hour, longer. */
const BAND_TONES = ["bg-warn", "bg-warn/45", "bg-accent/50", "bg-ink/20"];

/** The big number at the end of a retailer's row. */
function Figure({ value, unit, tone = "text-ink" }: { value: ReactNode; unit?: string; tone?: string }) {
  return (
    <span className={`display shrink-0 text-2xl font-bold leading-none tabular-nums ${tone}`}>
      {value}
      {unit && <span className="ms-1 text-sm font-semibold text-ink-3">{unit}</span>}
    </span>
  );
}

/** Twenty-four bars, midnight to midnight Eastern: ours solid, public reports pale above them, a dot under this hour. */
function HourChart({ s, nowHour }: { s: ShopShape; nowHour: number }) {
  const all = s.byHour.map((n, h) => n + s.reportedByHour[h]);
  const max = Math.max(1, ...all);
  const said = all.flatMap((n, h) => (n ? [`${hourText(h)}: ${n}`] : [])).join(", ");
  return (
    <div className="mt-3">
      <div className="flex h-14 items-end gap-[2px]" role="img" aria-label={`${s.name} restocks by hour, Eastern time. ${said}`}>
        {all.map((n, h) => (
          <div key={h} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${hourText(h)}: ${n}`}>
            {s.reportedByHour[h] > 0 && (
              <div
                className={`w-full rounded-t-[2px] ${h === s.peak ? "bg-accent/45" : "bg-accent/20"}`}
                style={{ height: `${(s.reportedByHour[h] / max) * 100}%`, minHeight: 2 }}
              />
            )}
            {s.byHour[h] > 0 && (
              <div
                className={`w-full ${s.reportedByHour[h] > 0 ? "" : "rounded-t-[2px]"} ${h === s.peak ? "bg-accent" : "bg-accent/55"}`}
                style={{ height: `${(s.byHour[h] / max) * 100}%`, minHeight: 2 }}
              />
            )}
            {n === 0 && <div className="h-px w-full bg-line" />}
          </div>
        ))}
      </div>
      <div className="mt-1 flex h-3 gap-[2px] text-[9px] leading-3 text-ink-3" aria-hidden>
        {all.map((_, h) => (
          <span key={h} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">
            {h === nowHour ? <span className="mt-[3px] h-1.5 w-1.5 rounded-full bg-ink" /> : (TICKS[h] ?? "")}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Seven strokes, Sunday to Saturday: the darker, the more restocks that day. */
function DayStrip({ s }: { s: ShopShape }) {
  const all = s.byDay.map((n, d) => n + s.reportedByDay[d]);
  const max = Math.max(1, ...all);
  const said = all.map((n, d) => `${DAY_NAMES[d]}: ${n}`).join(", ");
  return (
    <div className="mt-2 flex gap-1" role="img" aria-label={`${s.name} restocks by weekday. ${said}`}>
      {all.map((n, d) => (
        <span key={d} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${DAY_NAMES[d]}: ${n}`}>
          <span className="h-1.5 w-full rounded-full bg-accent" style={{ opacity: n ? 0.25 + 0.75 * (n / max) : 0.08 }} />
          <span className={`text-[9px] leading-3 ${d === s.peakDay ? "font-bold text-ink" : "text-ink-3"}`}>{LETTERS[d]}</span>
        </span>
      ))}
    </div>
  );
}

/** One bar split by how fast the timed restocks ended. */
function LengthBar({ s }: { s: ShopShape }) {
  const { bands, n } = s.lasts!;
  const said = bands.flatMap((k, i) => (k ? [`${BAND_LABELS[i]}: ${k} of ${n}`] : [])).join(", ");
  return (
    <div className="mt-3 flex h-2.5 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={`How long ${s.name} restocks lasted. ${said}`}>
      {bands.map((k, i) => k > 0 && <span key={i} className={BAND_TONES[i]} style={{ flex: `${k} 1 0%`, minWidth: 6 }} title={`${BAND_LABELS[i]}: ${k} of ${n}`} />)}
    </div>
  );
}

function Legend({ items }: { items: { mark: ReactNode; text: string }[] }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3 text-[11px] text-ink-3">
      {items.map((x) => (
        <span key={x.text} className="inline-flex items-center gap-1.5">
          {x.mark}
          {x.text}
        </span>
      ))}
    </div>
  );
}
const swatch = (tone: string) => <span className={`h-2.5 w-2.5 rounded-sm ${tone}`} />;

/** Numbered steps: three across on a laptop, a column on a phone. */
function Steps({ g }: { g: Guide }) {
  return (
    <ol className="grid gap-2 sm:grid-cols-3">
      {g.steps.map((s, i) => (
        <li key={i} className="flex gap-2.5 rounded-[var(--radius-3)] border border-line bg-[var(--fill-1)] p-3">
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-[var(--accent-ink)]">{i + 1}</span>
          <span className="min-w-0 text-sm leading-snug">
            <span className="block font-semibold text-ink">{s.title}</span>
            {s.hint && <span className="mt-0.5 block text-xs text-ink-3">{s.hint}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** A retailer's tab in "Buy it in time": its two numbers when the record has them, the steps, its guide. */
function Ready({ g, s }: { g: Guide; s?: ShopShape }) {
  const span = s?.lasts ? spanOf(s.lasts.medianSec) : null;
  return (
    <div>
      {(span || s?.peak != null) && (
        <div className="mb-3 flex flex-wrap gap-2">
          {span && (
            <span className="inline-flex items-baseline gap-1.5 rounded-full bg-warn/10 px-3 py-1.5 text-xs text-ink-3">
              <span className="text-sm font-bold tabular-nums text-warn">{span.value} {span.unit}</span>a restock lasts
            </span>
          )}
          {s?.peak != null && (
            <span className="inline-flex items-baseline gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1.5 text-xs text-ink-3">
              <span className="text-sm font-bold tabular-nums text-accent">{hourText(s.peak)} ET</span>busiest
            </span>
          )}
        </div>
      )}
      <Steps g={g} />
      {g.href && (
        <Link href={g.href} className="btn btn-ghost btn-sm mt-3">
          {g.name} guide
        </Link>
      )}
    </div>
  );
}

export function RestockInsights({ data }: { data: Insights }) {
  const { shapes, guides } = data;
  if (!shapes.length && !guides.length) return null;
  const nowHour = easternOf(data.at).hour;
  const patterned = shapes.find((s) => s.peak != null);
  const timed = shapes.filter((s) => s.lasts).sort((a, b) => a.lasts!.medianSec - b.lasts!.medianSec);
  const reported = shapes.some((s) => s.reported > 0);
  const owned = shapes.some((s) => s.own > 0);
  const total = shapes.reduce((n, s) => n + s.own + s.reported, 0);
  const shapeOf = (g: Guide) => shapes.find((s) => s.shop === g.shop);
  // The retailers with restocks on record lead the tabs, busiest first; the rest keep their order.
  const rank = (g: Guide) => {
    const i = shapes.findIndex((s) => s.shop === g.shop);
    return i < 0 ? shapes.length : i;
  };
  const tabs = guides.map((g, i) => ({ g, i })).sort((a, b) => rank(a.g) - rank(b.g) || a.i - b.i).map((x) => x.g);
  return (
    <div className="space-y-2.5">
      {guides.length > 0 && (
        <Section id="buy" group={DASHBOARD_GROUP} icon={<BoltIcon />} title="Buy it in time" defaultOpen={false}
          summary={timed[0] ? `${timed[0].name} · gone in ${spanText(timed[0].lasts!.medianSec)}` : "Ready before the alert"}>
          <ShopTabs label="Retailer" tabs={tabs.map((g) => ({ key: g.shop, name: g.name, body: <Ready g={g} s={shapeOf(g)} /> }))} />
        </Section>
      )}
      {shapes.length > 0 && (
        <Section id="restock-times" group={DASHBOARD_GROUP} icon={<ClockIcon />} title="When it restocks" defaultOpen={false}
          summary={patterned ? `${patterned.name} · ${hourText(patterned.peak!)} ET` : `${count(total, "restock")} on record`}>
          <div className="text-xs text-ink-3">Eastern time{!reported && data.since ? ` · since ${dayText(data.since)}` : ""}</div>
          <ul className="divide-y divide-line">
            {shapes.map((s) => (
              <li key={s.shop} className="py-4">
                <div className="flex items-end justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold">{s.name}</div>
                    <div className="mt-0.5 text-xs text-ink-3">
                      {[s.own > 0 && count(s.own, "restock"), s.reported > 0 && count(s.reported, "report"), s.last != null && `last ${dayText(s.last)}`].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  {s.peak != null && <Figure value={hourText(s.peak)} tone="text-accent" />}
                </div>
                <HourChart s={s} nowHour={nowHour} />
                {s.peakDay != null && <DayStrip s={s} />}
              </li>
            ))}
          </ul>
          <Legend items={[
            ...(reported && owned ? [{ mark: swatch("bg-accent"), text: `Our record${data.since ? `, since ${dayText(data.since)}` : ""}` }] : []),
            ...(reported ? [{ mark: swatch("bg-accent/20"), text: `Earlier reports${data.reports ? `, ${data.reports}` : ""}` }] : []),
            { mark: <span className="h-1.5 w-1.5 rounded-full bg-ink" />, text: "Now" },
          ]} />
        </Section>
      )}
      {timed.length > 0 && (
        <Section id="sellout-times" group={DASHBOARD_GROUP} icon={<HourglassIcon />} title="How long it lasts" defaultOpen={false}
          summary={`${timed[0].name} · ${spanText(timed[0].lasts!.medianSec)}`}>
          <div className="text-xs text-ink-3">Typical time from first seen to gone</div>
          <ul className="divide-y divide-line">
            {timed.map((s) => {
              const span = spanOf(s.lasts!.medianSec);
              return (
                <li key={s.shop} className="py-4">
                  <div className="flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold">{s.name}</div>
                      <div className="mt-0.5 text-xs text-ink-3">{count(s.lasts!.n, "restock")} timed</div>
                    </div>
                    <Figure value={span.value} unit={span.unit} tone={s.lasts!.medianSec < 300 ? "text-warn" : "text-ink"} />
                  </div>
                  <LengthBar s={s} />
                </li>
              );
            })}
          </ul>
          <Legend items={BAND_LABELS.map((text, i) => ({ mark: swatch(BAND_TONES[i]), text }))} />
        </Section>
      )}
    </div>
  );
}

/** The modules as they stream in under a dashboard's editor. A read that fails draws nothing. */
export async function MemberRestocks({ load }: { load: () => Promise<Insights> }) {
  const data = await load().catch(() => null);
  return data ? <RestockInsights data={data} /> : null;
}
export function RestocksFallback() {
  return (
    <div className="space-y-2.5">
      <FoldedRowSkeleton />
      <FoldedRowSkeleton />
    </div>
  );
}

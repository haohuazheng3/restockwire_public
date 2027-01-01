"use client";
/** Members pick one or more Duo storage and colour combinations. */
import { COLOR_META, STORAGE_ORDER } from "@/lib/apple/catalog-core";
import { PICKUP_MODEL, PICKUP_PHONE } from "@/lib/apple/offered";
import { COUNTRIES, formatPrice, type CountryCode } from "@/lib/apple/countries";
import type { GeoStore } from "@/lib/geo";
import { phoneKey, type Phone } from "@/lib/alertSet";
import { useLang, useT } from "@/components/i18n/LangProvider";
import { fill, price, bidi } from "@/lib/i18n/format";
import { colorLabel, configLabel } from "@/lib/i18n/places";
import type { Lang } from "@/lib/i18n/locales";

/**
 * A store as the picker of another country's page receives it (no hours or addresses: they stay on the server).
 * In another language: Apple's names there for the store, its city and its region (catalog.pickerStore).
 */
export type PickerStore = GeoStore & Required<Pick<GeoStore, "slug" | "country" | "region">> & { label?: string; cityLabel?: string; regionLabel?: string };

export interface PhoneConfig { storage: string; color: string; price: number; partNumber: string; colorLabel?: string; priceLabel?: string }
export interface PhoneCatalog {
  configs: Record<typeof PICKUP_MODEL, PhoneConfig[]>;
  country?: CountryCode;
  stores?: PickerStore[];
}

export function PhoneMatrix({ catalog, selected, onToggle, disabled = false }: {
  catalog: PhoneCatalog; selected: Phone[]; onToggle: (p: Phone) => void; disabled?: boolean;
}) {
  const d = useT().alerts.matrix;
  const lang = useLang();
  const model = PICKUP_MODEL;
  const configs = catalog.configs[model];
  const storages = STORAGE_ORDER.filter((s) => configs.some((c) => c.storage === s));
  const colors = [...new Set(configs.map((c) => c.color))];
  const picked = new Set(selected.map(phoneKey));
  const colorName = (c: string) => configs.find((x) => x.color === c)?.colorLabel ?? colorLabel(c, lang);
  const priceOf = (cfg: (typeof configs)[number]) => (lang !== "en" ? cfg.priceLabel ?? price(lang, COUNTRIES[catalog.country ?? "us"], cfg.price)
    : catalog.country && catalog.country !== "us" ? formatPrice(COUNTRIES[catalog.country], cfg.price) : `$${cfg.price.toLocaleString("en-US")}`);
  return (
    <div>
      <h3 className="text-sm font-semibold text-ink">{PICKUP_PHONE.name}</h3>
      <div className="mt-4 max-w-2xl overflow-x-auto">
        <table className="w-full min-w-[18rem] border-separate border-spacing-1.5 text-sm" aria-label={fill(d.configs, { model: PICKUP_PHONE.name })}>
          <thead>
            <tr>
              <th className="w-16" />
              {colors.map((c) => (
                <th key={c} scope="col" className="pb-1 text-center align-bottom text-xs font-medium text-ink-2">
                  <span className="mx-auto mb-1 block h-4 w-4 rounded-full border border-ink/15" style={{ background: COLOR_META[c]?.hex ?? "#888" }} aria-hidden />
                  {colorName(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {storages.map((s) => (
              <tr key={s}>
                <th scope="row" className="pe-1 text-start text-xs font-semibold text-ink-2">{s}</th>
                {colors.map((c) => {
                  const cfg = configs.find((x) => x.storage === s && x.color === c);
                  if (!cfg) return <td key={c} />;
                  const p = { model, storage: s, color: c };
                  const on = picked.has(phoneKey(p));
                  return (
                    <td key={c} className="p-0">
                      <button type="button" role="checkbox" aria-checked={on} aria-label={`${s} ${colorName(c)}`} disabled={disabled} onClick={() => onToggle(p)} style={{ color: on ? "var(--ink)" : "var(--ink-3)" }}
                        className={`flex h-12 w-full flex-col items-center justify-center gap-0.5 rounded-xl border text-xs transition disabled:opacity-50 ${on ? "border-accent bg-accent/10" : "border-line-2 hover:border-ink/30"}`}>
                        <span className={`flex h-4 w-4 items-center justify-center rounded-[5px] border text-[10px] font-bold ${on ? "border-accent bg-accent" : "border-ink/25"}`} style={on ? { color: "var(--accent-ink)" } : undefined} aria-hidden>{on ? "✓" : ""}</span>
                        <span className="tabular-nums">{priceOf(cfg)}</span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** "iPhone Duo 256GB Night Sky", or "Duo 256GB Night Sky" short; the colour in Apple's name for it in `lang`. */
export function phoneName(p: Phone, short = false, lang: Lang = "en"): string {
  if (p.model !== PICKUP_MODEL) return "";
  return `${short ? bidi(PICKUP_PHONE.short, lang) : PICKUP_PHONE.name} ${configLabel(p, lang)}`;
}

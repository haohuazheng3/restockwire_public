"use client";
/** A row of retailer chips over one body at a time: the dashboards have many retailers and little room. */
import { useState, type ReactNode } from "react";

export function ShopTabs({ tabs, label }: { tabs: { key: string; name: string; body: ReactNode }[]; label: string }) {
  const [on, setOn] = useState(tabs[0]?.key);
  const current = tabs.find((t) => t.key === on) ?? tabs[0];
  if (!current) return null;
  return (
    <div>
      {tabs.length > 1 && (
        <div role="tablist" aria-label={label} className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
          {tabs.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={t.key === current.key} data-on={t.key === current.key}
              onClick={() => setOn(t.key)} className="chip chip-sm shrink-0">
              {t.name}
            </button>
          ))}
        </div>
      )}
      <div role="tabpanel">{current.body}</div>
    </div>
  );
}

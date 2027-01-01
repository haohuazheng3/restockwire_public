"use client";

import { formats, type ProductFormat } from "@/lib/pokemon/formats";

const options = [{ id: "", label: "All" }, ...formats] as const;

export function FormatFilter({ value, onChange }: {
  value: ProductFormat;
  onChange: (value: ProductFormat) => void;
}) {
  return (
    <div role="group" aria-label="Filter by packaging"
      className="pokemon-formats grid grid-cols-[.63fr_1fr_1.4fr] gap-1.5 sm:flex sm:flex-wrap">
      {options.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={"min-h-10 rounded-xl px-1 !text-[13px] !font-medium transition-colors max-[359px]:!text-xs sm:grow sm:px-3 " +
            (value === id ? "bg-accent !text-white" : "bg-[var(--fill-1)] !text-ink hover:bg-[var(--fill-2)]")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

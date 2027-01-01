"use client";

import { useState } from "react";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { StockIcon } from "@/components/stock/StockIcon";

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]/g, "");

export function CostcoFinder({ locations, suffix = "" }: { locations: [string, string, string][]; suffix?: string }) {
  const [text, setText] = useState("");
  const key = normalize(text);
  const found = key
    ? locations.filter(([label, region]) =>
        /^\d+$/.test(key)
          ? label.endsWith("#" + key)
          : normalize(label + " " + region).includes(key) || normalize(region).startsWith(key),
      )
    : [];
  return (
    <div className="space-y-2">
      <label className="flex min-h-12 items-center gap-3 rounded-2xl border border-line bg-pane-2 px-4 focus-within:ring-2 focus-within:ring-accent">
        <StockIcon name="pin" className="text-accent" />
        <input
          type="search"
          className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label="Find a Costco by city, state or location number"
          placeholder="City, state or warehouse #"
          autoComplete="off"
        />
      </label>
      {key && (
        <div className="rounded-xl border border-line p-2">
          <p role="status" className="px-2 py-1 text-xs text-ink-2">
            {found.length ? found.length + " matching locations" : "No match. Try the city or Costco location number."}
          </p>
          <div className="max-h-72 divide-y divide-line overflow-y-auto">
            {found.map(([label, , path]) => (
              <Link
                key={path}
                href={path + suffix}
                prefetch={false}
                className="flex min-h-11 items-center justify-between rounded-lg px-2 text-sm font-semibold hover:bg-accent/5"
              >
                {label}
                <span aria-hidden className="text-accent">
                  →
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

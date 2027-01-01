"use client";

import { useState, type ReactNode } from "react";

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(pokemon|cards?|tcg|asin|tcin|sku|item|number)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// The initial HTML contains every public row. Only the search strings and
// rendered cells cross this boundary, never a worker snapshot or seller log.
export function RecordSearch({
  rows,
  head,
}: {
  rows: { id: string; keywords: string; cells: ReactNode }[];
  head: ReactNode;
}) {
  const [text, setText] = useState("");
  const terms = normalize(text).split(" ").filter(Boolean);
  const visible = terms.length ? rows.filter((row) => terms.every((t) => normalize(row.keywords).includes(t))) : rows;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <input
          className="min-h-11 w-full max-w-md rounded-xl border border-line bg-pane px-3 text-base text-ink focus:border-accent focus:ring-1 focus:ring-accent focus:outline-none"
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Product, retailer or item number"
          aria-label="Search restock history"
        />
        <span role="status" className="ms-auto text-sm text-ink-2 tabular-nums">
          {visible.length} of {rows.length} listings
        </span>
      </div>
      {visible.length ? (
        <table className="block w-full table-fixed text-left text-sm tabular-nums sm:table">
          <caption className="sr-only">Public shipping history by exact retailer item number</caption>
          {head}
          <tbody className="block sm:table-row-group">
            {visible.map((row) => (
              <tr
                className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line py-4 align-top sm:table-row sm:py-0"
                key={row.id}
              >
                {row.cells}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-sm">
          No matching product.{" "}
          <button type="button" onClick={() => setText("")} className="min-h-10 cursor-pointer font-medium text-accent">
            Clear search
          </button>
        </p>
      )}
    </>
  );
}

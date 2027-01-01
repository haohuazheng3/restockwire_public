"use client";
import { useState, useEffect, useRef } from "react";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { Icon } from "./Bits";
import { Sheet } from "@/components/gpu/Dialog";
type Match = { path: string; name: string; detail: string };
export function Lookup({ close }: { close?: () => void }) {
  const [term, set] = useState(""),
    [matches, results] = useState<Match[]>([]),
    [note, message] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (close) field.current?.focus();
  }, [close]);
  useEffect(() => {
    const q = term.trim();
    if (q.length < 2) return;
    const c = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await fetch("/api/gold/search", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query: q }),
          signal: AbortSignal.any([c.signal, AbortSignal.timeout(8000)]),
        });
        if (!r.ok) throw new Error("Search unavailable");
        const list = await r.json();
        if (!c.signal.aborted) {
          results(list);
          message(list.length ? "" : "No match. Try a weight, a mint or an item number.");
        }
      } catch {
        if (!c.signal.aborted) message("Search unavailable. Browse the pages below.");
      }
    }, 220);
    return () => {
      c.abort();
      clearTimeout(timer);
    };
  }, [term]);
  return (
    <div className="ps-search">
      <label className="ps-search-box">
        <Icon name="search" />
        <input
          type="search"
          aria-label="Search gold by weight, mint or item number"
          placeholder="Weight, mint or Costco item number"
          ref={field}
          value={term}
          maxLength={60}
          onChange={(e) => {
            set(e.target.value);
            results([]);
            message("");
          }}
        />
      </label>
      {note && (
        <p className="ps-small" role="status">
          {note}
        </p>
      )}
      {matches.map((m) => (
        <Link href={m.path} key={m.path} className="ps-row" onClick={close}>
          <span className="ps-copy">
            <b>{m.name}</b>
            <small>{m.detail}</small>
          </span>
          <Icon name="next" size={16} />
        </Link>
      ))}
      {close && !matches.length && (
        <div className="ps-chips">
          {[
            ["/gold/us/types", "Types"],
            ["/gold/us/weights", "Weights"],
            ["/gold/us/mints", "Mints"],
            ["/gold/us/prices", "Prices"],
          ].map(([href, name]) => (
            <Link key={href} href={href} onClick={close}>
              {name}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
export default function Search() {
  const [open, set] = useState(false);
  return (
    <>
      <button
        aria-label="Search Costco gold"
        className="grid size-9 place-items-center rounded-full bg-fill-1"
        onClick={() => set(true)}
        type="button"
      >
        <Icon name="search" size={16} />
      </button>
      {open && (
        <Sheet title="Find a bar, coin or mint" section="search" eyebrow="Costco gold" close={() => set(false)}>
          <Lookup close={() => set(false)} />
        </Sheet>
      )}
    </>
  );
}

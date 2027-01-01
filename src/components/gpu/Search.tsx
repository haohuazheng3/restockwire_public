"use client";
import { useState, useEffect, useRef } from "react";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { Icon } from "./Bits";
import { Sheet } from "./Dialog";
import { type Model } from "@/lib/gpu/catalog";
type Match = { path: string; name: string; detail: string };
export function Lookup({ close, model }: { close?: () => void; model?: Model }) {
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
        const r = await fetch("/api/gpu/search", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query: q, model }),
          signal: AbortSignal.any([c.signal, AbortSignal.timeout(8000)]),
        });
        if (!r.ok) throw new Error("Search unavailable");
        const list = await r.json();
        if (!c.signal.aborted) {
          results(list);
          message(list.length ? "" : "No match. Try a card, a brand or a retailer.");
        }
      } catch {
        if (!c.signal.aborted) message("Search unavailable. Browse the pages below.");
      }
    }, 220);
    return () => {
      c.abort();
      clearTimeout(timer);
    };
  }, [term, model]);
  return (
    <div className="ps-search">
      <label className="ps-search-box">
        <Icon name="search" />
        <input
          type="search"
          aria-label="Search graphics cards, brands and retailers"
          placeholder="Card, brand, retailer or item number"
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
            ["/gpu/us/cards", "Cards"],
            ["/gpu/us/retailers", "Retailers"],
            ["/gpu/us/brands", "Brands"],
            ["/gpu/us/prices", "Prices"],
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
        aria-label="Search graphics cards"
        className="grid size-9 place-items-center rounded-full bg-fill-1"
        onClick={() => set(true)}
        type="button"
      >
        <Icon name="search" size={16} />
      </button>
      {open && (
        <Sheet title="Find a card or retailer" section="search" eyebrow="Graphics cards" close={() => set(false)}>
          <Lookup close={() => set(false)} />
        </Sheet>
      )}
    </>
  );
}

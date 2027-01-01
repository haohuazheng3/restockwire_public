"use client";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { TrackingChoice } from "./Consent";
import { useLiveView } from "./LiveView";

export function Footer() {
  const { account, board } = useLiveView();
  return (
    <footer className="mt-8 border-t border-line px-4 py-7 text-sm text-ink-2">
      <nav aria-label="Support" className="mx-auto flex max-w-5xl flex-wrap justify-center gap-x-5 gap-y-3">
        {!account && <Link href="/about">About</Link>}
        {board === "pokemon" && <Link href="/pokemon/help">Pokémon help</Link>}
        {board === "ps5" && <Link href="/ps5/help">PS5 help</Link>}
        {board === "gpu" && <Link href="/gpu/help">Graphics card help</Link>}
        {board === "gold" && <Link href="/gold/help">Gold help</Link>}
        <Link href="/contact">Contact</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/refunds">Refunds</Link>
        <TrackingChoice />
      </nav>
    </footer>
  );
}

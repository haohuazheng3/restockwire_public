"use client";
import { useState } from "react";
import { PendingLink as Link } from "@/components/ui/PendingLink";

export function PlanFinder({ plans }: { plans: readonly { limit: number; usd: number }[] }) {
  const [count, setCount] = useState(plans[0].limit);
  const plan = plans.find((p) => p.limit >= count)!;
  const max = plans.at(-1)!.limit;
  return (
    <section className="pane grid items-center gap-3 p-4 sm:grid-cols-[1.3fr_1fr] sm:gap-7 sm:p-6">
      <div>
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="watch-count" className="font-semibold">Products to track</label>
          <output htmlFor="watch-count" className="min-w-11 rounded-xl bg-[var(--accent-soft)] py-1 text-center text-lg font-semibold text-accent tabular-nums">
            {count}
          </output>
        </div>
        <input id="watch-count" type="range" className="mt-1 block h-8 w-full cursor-pointer accent-[var(--accent)]"
          min={1} max={max} value={count} onChange={(e) => setCount(Number(e.target.value))} />
        <div className="flex justify-between text-xs text-ink-2 tabular-nums" aria-hidden="true"><span>1</span><span>{max}</span></div>
      </div>
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-[var(--fill-1)] p-4" aria-live="polite">
        <div>
          <p><strong className="display text-3xl tabular-nums">${plan.usd}</strong><span className="text-sm text-ink-2">/mo</span></p>
          <p className="mt-1 text-xs text-ink-2">Up to {plan.limit} products</p>
        </div>
        <Link className="btn btn-sm btn-ghost" href={"/pokemon/pricing/" + plan.limit + "-products"}>
          Details →
        </Link>
      </div>
    </section>
  );
}

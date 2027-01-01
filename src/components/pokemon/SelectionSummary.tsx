import { useState } from "react";
import { byId } from "@/lib/pokemon/catalog";
import type { SetupState } from "@/lib/pokemon/setup";
import { ProductThumb } from "./ProductThumb";

// What was picked, shown once on the options step. The plan step does not repeat it.
export function SelectionSummary({ state, edit }: {
  state: Pick<SetupState, "ids">; edit: (step: number) => void;
}) {
  const [expanded, show] = useState(false);
  const [first, ...others] = state.ids;
  const product = byId.get(first);
  if (!product) return null;
  const count = state.ids.length;
  return <div className="pokemon-picks rounded-2xl bg-[var(--fill-1)] px-3 py-2 text-start">
    <div className="flex items-center gap-2.5">
      <ProductThumb id={first} small />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] leading-4 font-semibold">{product.title}</p>
        {!!others.length && <button type="button" aria-expanded={expanded} onClick={() => show(!expanded)}
          className="pokemon-pick-details min-h-8 !text-xs !font-medium !text-accent">
          {expanded ? "Show less" : <><span>{"+" + others.length + " more · "}</span>{"View all " + count}</>}
        </button>}
      </div>
      <button type="button" className="min-h-10 min-w-9 shrink-0 !text-xs !font-semibold !text-accent" onClick={() => edit(1)}
        aria-label="Edit products">Edit</button>
    </div>
    {expanded && <ul className="divide-y divide-line">{others.map(id => (
      <li key={id} className="flex items-center gap-2.5 py-2 text-xs">
        <ProductThumb id={id} small />
        <span>{byId.get(id)?.title}</span>
      </li>
    ))}</ul>}
  </div>;
}

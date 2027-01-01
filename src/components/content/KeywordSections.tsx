import type { Block } from "@/lib/content/types";
import type { ModelKey } from "@/lib/apple/catalog";
import type { Facts } from "@/lib/content/facts";
import { Inline } from "./Inline";
import { BlockView } from "./Blocks";

export interface KeywordSection {
  id: string;
  h2: string;
  lead: string;
  blocks: Block[];
}

/** Sections whose H2 is a secondary keyword's entry title; each opens with a one-to-two sentence answer. */
export function KeywordSections({ sections, facts, model }: { sections: KeywordSection[]; facts: Facts; model?: ModelKey }) {
  if (sections.length === 0) return null;
  return (
    <div className="pane divide-y divide-line px-4 sm:px-6">
      {sections.map((s, index) => (
        <details
          key={s.id}
          id={s.id}
          className="rw-disclosure scroll-mt-24"
          open={index === 0 || s.blocks.some((b) => b.t === "cta" || b.t === "live" || (b.t === "note" && b.tone === "warn"))}
        >
          <summary>
            <h2 className="text-lg font-semibold leading-snug sm:text-xl">{s.h2}</h2>
          </summary>
          <div className="prose-site rw-info pb-3">
            <p className="font-medium text-ink">
              <Inline text={s.lead} facts={facts} />
            </p>
            {s.blocks.map((b, k) => (
              <BlockView key={k} b={b} facts={facts} model={model} />
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

export function slugId(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

import type { ReactNode } from "react";
import { StockIcon } from "./StockIcon";

/** Keep the full text and links in the document without requiring JavaScript. */
export function StockDetails({ title, children, className = "" }: { title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <details className={`group/details ${className}`}>
      <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 rounded-lg text-sm font-medium text-accent [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <StockIcon name="down" className="transition-transform group-open/details:rotate-180" />
      </summary>
      <div className="space-y-3 pb-2 pt-1 text-sm leading-relaxed text-ink-2">{children}</div>
    </details>
  );
}

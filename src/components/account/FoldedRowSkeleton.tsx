/**
 * A folded dashboard row as a placeholder (the account page's loading.tsx and the restock rows still streaming in):
 * the icon tile, the title, the one-line summary and the chevron, at the height Section draws a folded row
 * (a 24 px title over a 20 px line), so nothing moves when the real row replaces it.
 */
export function FoldedRowSkeleton({ pills = false }: { /** The notifications row: two status pills where the summary starts. */ pills?: boolean }) {
  return (
    <section className="pane flex items-center gap-3 px-4 py-3.5 sm:px-5" aria-hidden>
      <div className="skeleton h-9 w-9 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <div className="flex h-6 items-center"><div className="skeleton h-5 w-44 max-w-[70%]" /></div>
        <div className="mt-0.5 flex h-5 items-center gap-2">
          {pills && <><div className="skeleton h-5 w-12 shrink-0 rounded-full" /><div className="skeleton h-5 w-12 shrink-0 rounded-full" /></>}
          <div className="skeleton h-4 w-56 max-w-full" />
        </div>
      </div>
      <div className="skeleton h-5 w-5 shrink-0 rounded-full" />
    </section>
  );
}

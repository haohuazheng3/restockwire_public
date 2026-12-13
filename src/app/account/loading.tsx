import { Skeleton } from "@/components/ui/Skeleton";
import { FoldedRowSkeleton } from "@/components/account/FoldedRowSkeleton";
import { requestLocale } from "@/lib/i18n/server";
import { dict } from "@/lib/i18n/dict";

/**
 * Account, as it will draw: the title with the address under it and "Sign out", the alerts headline, then the
 * accordion's rows folded (notifications with its two pills, phones, stores, plan, checkout guide, alerts sent,
 * language, delete). The restock rows stream in later with their own folded placeholders (RestockTimesSkeleton).
 */
export default async function AccountLoading() {
  const d = dict((await requestLocale()).lang).account;
  return (
    <div className="mx-auto max-w-3xl space-y-2.5 px-4 pt-6" aria-busy="true" aria-label={d.loading}>
      <div className="flex items-center justify-between gap-3 pb-1 pt-1">
        <div className="min-w-0 flex-1">
          <Skeleton className="h-9 w-48 sm:h-10" />
          <Skeleton className="mt-1.5 h-4 w-56 max-w-full" />
        </div>
        <Skeleton className="h-8 w-24 shrink-0 rounded-full" />
      </div>
      <div className="rounded-[var(--radius)] border border-accent/20 bg-accent/[0.06] px-4 py-3.5 sm:px-5">
        <Skeleton className="h-6 w-64 max-w-full" />
        <Skeleton className="mt-1.5 h-4 w-2/3 max-w-sm" />
      </div>
      <FoldedRowSkeleton pills />
      {Array.from({ length: 7 }).map((_, i) => <FoldedRowSkeleton key={i} />)}
    </div>
  );
}

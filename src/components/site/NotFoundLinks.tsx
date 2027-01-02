"use client";

import { usePathname } from "next/navigation";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { boards } from "@/lib/liveBoards";
import { closestPages } from "@/lib/notFound";

const live = [boards.pokemon, boards.ps5, boards.gpu, boards.gold];

/** On the 404 page: the pages the address was most likely after, then every live board. */
export function NotFoundLinks() {
  const picks = closestPages(usePathname() ?? "");
  const rest = live.filter((b) => !picks.some((p) => p.href === b.live));
  return (
    <>
      {picks.length > 0 && (
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {picks.map((p) => <Link key={p.href} href={p.href} className="btn btn-primary">{p.label}</Link>)}
        </div>
      )}
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {rest.map((b, i) => (
          <Link key={b.live} href={b.live} className={picks.length === 0 && i === 0 ? "btn btn-primary" : "btn btn-ghost"}>{b.label}</Link>
        ))}
        <Link href="/account?from=home" className="btn btn-ghost">My alerts</Link>
      </div>
    </>
  );
}

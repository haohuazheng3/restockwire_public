"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { useT } from "@/components/i18n/LangProvider";
import { isAppPath, localeFromSegment } from "@/lib/i18n/locales";
import { boards } from "@/lib/liveBoards";
import { useLiveView } from "./LiveView";

/** The prefix of the country tree a path belongs to ("" for the US). */
export function treePrefix(pathname: string, app: string | null): string {
  const seg = pathname.split("/")[1];
  if (localeFromSegment(seg)?.native) return `/${seg}`;
  return isAppPath(pathname) && app ? `/${app}` : "";
}

export function HeaderNav() {
  const pathname = usePathname() ?? "/";
  const d = useT().chrome.nav;
  const { board } = useLiveView();
  const row = useRef<HTMLElement>(null);
  // The row scrolls sideways on a narrow screen: keep the current section inside it.
  useEffect(() => {
    const nav = row.current;
    const cur = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !cur) return;
    const left = cur.offsetLeft - 16, right = cur.offsetLeft + cur.offsetWidth + 16;
    if (left < nav.scrollLeft) nav.scrollLeft = Math.max(0, left);
    else if (right > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = right - nav.clientWidth;
  }, [pathname, board]);
  if (board === "duo") return null;
  const { pricing } = boards[board];
  const explore = board === "ps5" ? "/ps5/us" : board === "gpu" ? "/gpu/us" : board === "gold" ? "/gold/us" : "/pokemon/us";
  const linkClass = "flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-[13px] font-semibold text-ink-2 transition-colors hover:bg-ink/5 hover:text-ink aria-[current]:bg-accent/10 aria-[current]:text-accent md:px-4 md:text-sm";
  return (
    <nav ref={row} aria-label={d.main}
      className="min-w-0 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-md:order-last max-md:-mx-4 max-md:w-[calc(100%+2rem)] max-md:pb-1.5 max-md:[mask-image:linear-gradient(to_right,transparent,#000_14px,#000_calc(100%-16px),transparent)]">
      {/* w-max + auto margins: centred while everything fits, flush left and swipeable once it does not. */}
      <div className="relative mx-auto flex w-max items-center gap-0.5 max-md:px-4 sm:gap-1">
        <Link href={boards.pokemon.live} aria-current={pathname === "/" ? "page" : undefined} className={linkClass}>Pokémon Live</Link>
        <Link href={boards.ps5.live} aria-current={pathname === "/ps5" ? "page" : undefined} className={linkClass}>PS5 Live</Link>
        <Link href={boards.gpu.live} aria-current={pathname === "/gpu" ? "page" : undefined} className={linkClass}>GPU Live</Link>
        <Link href={boards.gold.live} aria-current={pathname === "/gold" ? "page" : undefined} className={linkClass}>Gold Live</Link>
        <Link href={explore} aria-current={pathname.startsWith(explore) ? "page" : undefined} className={linkClass}>Explore</Link>
        <Link href={pricing} aria-current={pathname.startsWith(pricing) ? "page" : undefined} className={linkClass}>Pricing</Link>
      </div>
    </nav>
  );
}

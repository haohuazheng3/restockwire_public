import { PendingLink as Link } from "@/components/ui/PendingLink";
import { LogoMark } from "./Logo";
import { AuthNav } from "./AuthNav";
import { SiteSearch } from "./SiteSearch";
import { ThemeToggle } from "./ThemeToggle";
import { HeaderNav } from "./HeaderNav";
import type { Locale } from "@/lib/i18n/locales";
import { CDICTS } from "@/lib/i18n/cdict/all";

export function Header({ loc }: { loc: Locale }) {
  return (
    <header className="site-header sticky top-0 z-40">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-2 px-4 md:flex-nowrap">
        <Link href="/" className="flex h-[54px] shrink-0 items-center md:me-2"
          aria-label={CDICTS[loc.lang].chrome.nav.home}>
          <LogoMark size={32} />
        </Link>
        <HeaderNav />
        <div className="ms-auto flex shrink-0 items-center gap-1.5 lg:gap-2">
          <AuthNav />
          <SiteSearch />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}

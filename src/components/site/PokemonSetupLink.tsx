"use client";

import { lazy, Suspense } from "react";
import { usePathname } from "next/navigation";
import { PendingLink as Link } from "@/components/ui/PendingLink";

function SetupLink({ href, footer }: { href: string; footer: boolean }) {
  return footer ? (
    <li><Link href={href} className="hover:text-ink">Set up alerts</Link></li>
  ) : (
    <Link href={href} className="btn btn-primary btn-sm shrink-0 whitespace-nowrap">Set up alerts</Link>
  );
}

// Keep the Pokémon catalog out of the shared iPhone navigation bundle.
const PageLink = lazy(async () => {
  const { setupEntry } = await import("@/lib/pokemon/entry");
  return {
    default: function PageLink({ path, footer }: { path: string; footer: boolean }) {
      const href = setupEntry(path);
      return href ? <SetupLink href={href} footer={footer} /> : null;
    },
  };
});

export function PokemonSetupLink({ footer = false }: { footer?: boolean }) {
  const path = usePathname() ?? "/";
  if (path === "/pokemon/setup" || path === "/account/pokemon" || path === "/pokemon/sso-callback") return null;
  if (!path.startsWith("/pokemon")) return footer ? <SetupLink href="/pokemon/setup" footer /> : null;
  return <Suspense fallback={null}><PageLink path={path} footer={footer} /></Suspense>;
}

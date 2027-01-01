"use client";

import { usePathname } from "next/navigation";
import { boardForPath } from "@/lib/liveBoards";
import { PendingLink as Link } from "@/components/ui/PendingLink";

export function useLiveView() {
  const pathname = usePathname() ?? "/";
  const account = pathname === "/account" || pathname.startsWith("/account/");
  const board = boardForPath(pathname);
  // Generic entry points must also work for returning pickup subscribers.
  const accountHref = board === "ps5" ? "/account/ps5" : board === "gpu" ? "/account/gpu" : board === "gold" ? "/account/gold" : pathname === "/pokemon/setup" ? "/account/pokemon" : account ? (board === "duo" ? "/account" : "/account/pokemon") : "/account?from=home";
  return { home: pathname === "/", account, board, accountHref };
}

export function MyAlertsLink() {
  const { accountHref } = useLiveView();
  return <Link href={accountHref}>My alerts</Link>;
}

import type { ReactNode } from "react";
import { publication } from "@/lib/pokemon/publicRead";
import { versionOf, type Scope } from "@/lib/pokemon/publicCycle";
import { StockRefresh } from "./StockRefresh";

export async function PublicView({ scope, children }: { scope: Scope; children: ReactNode }) {
  const data = await publication();
  const initial = data ? { version: versionOf(data.revisions, scope), at: data.revisions.at } : null;
  return <StockRefresh initial={initial} scope={scope}>{children}</StockRefresh>;
}

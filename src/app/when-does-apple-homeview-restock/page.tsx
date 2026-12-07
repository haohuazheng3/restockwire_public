import type { Metadata } from "next";
import { GearQuestionPage, gearQuestionMetadata } from "@/components/pages/GearQuestionPage";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return gearQuestionMetadata("homeview", "restock-times");
}

/** /when-does-apple-homeview-restock (Apple HomeView): restock hours on each store's clock, day by day, store by store. Drawn by components/pages/GearQuestionPage.tsx. */
export default function Page() {
  return <GearQuestionPage product="homeview" kind="restock-times" />;
}

import type { Metadata } from "next";
import { GearQuestionPage, gearQuestionMetadata } from "@/components/pages/GearQuestionPage";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return gearQuestionMetadata("apple-tv-4k", "restock-times");
}

/** /when-does-apple-tv-4k-restock (Apple TV 4K): restock hours on each store's clock, day by day, store by store. Drawn by components/pages/GearQuestionPage.tsx. */
export default function Page() {
  return <GearQuestionPage product="apple-tv-4k" kind="restock-times" />;
}

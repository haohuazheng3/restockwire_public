import type { Metadata } from "next";
import { GearQuestionPage, gearQuestionMetadata } from "@/components/pages/GearQuestionPage";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return gearQuestionMetadata("apple-tv-4k", "stock-alerts");
}

/** /apple-tv-4k-restock-alerts (Apple TV 4K): what one alert covers, the faster wire for named stores, plans. Drawn by components/pages/GearQuestionPage.tsx. */
export default function Page() {
  return <GearQuestionPage product="apple-tv-4k" kind="stock-alerts" />;
}

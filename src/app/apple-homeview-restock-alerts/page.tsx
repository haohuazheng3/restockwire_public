import type { Metadata } from "next";
import { GearQuestionPage, gearQuestionMetadata } from "@/components/pages/GearQuestionPage";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return gearQuestionMetadata("homeview", "stock-alerts");
}

/** /apple-homeview-restock-alerts (Apple HomeView): what one alert covers, the faster wire for named stores, plans. Drawn by components/pages/GearQuestionPage.tsx. */
export default function Page() {
  return <GearQuestionPage product="homeview" kind="stock-alerts" />;
}

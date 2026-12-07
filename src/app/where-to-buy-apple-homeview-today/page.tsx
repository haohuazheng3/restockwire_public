import type { Metadata } from "next";
import { GearQuestionPage, gearQuestionMetadata } from "@/components/pages/GearQuestionPage";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return gearQuestionMetadata("homeview", "where-to-buy");
}

/** /where-to-buy-apple-homeview-today (Apple HomeView): stores that can hand it over today, the channels, Apple's price. Drawn by components/pages/GearQuestionPage.tsx. */
export default function Page() {
  return <GearQuestionPage product="homeview" kind="where-to-buy" />;
}

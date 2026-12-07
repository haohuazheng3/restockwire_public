import type { Metadata } from "next";
import { GearQuestionPage, gearQuestionMetadata } from "@/components/pages/GearQuestionPage";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return gearQuestionMetadata("homeview", "stock-checker");
}

/** /apple-homeview-availability-checker (Apple HomeView): every US Apple Store, counted state by state, and each other country selling it. Drawn by components/pages/GearQuestionPage.tsx. */
export default function Page() {
  return <GearQuestionPage product="homeview" kind="stock-checker" />;
}

import type { Metadata } from "next";
import { GearQuestionPage, gearQuestionMetadata } from "@/components/pages/GearQuestionPage";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return gearQuestionMetadata("homeview", "back-in-stock");
}

/** /is-apple-homeview-back-in-stock (Apple HomeView): yes or no from the newest read, plus the latest confirmed restocks. Drawn by components/pages/GearQuestionPage.tsx. */
export default function Page() {
  return <GearQuestionPage product="homeview" kind="back-in-stock" />;
}

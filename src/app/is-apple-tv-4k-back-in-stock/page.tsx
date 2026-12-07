import type { Metadata } from "next";
import { GearQuestionPage, gearQuestionMetadata } from "@/components/pages/GearQuestionPage";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return gearQuestionMetadata("apple-tv-4k", "back-in-stock");
}

/** /is-apple-tv-4k-back-in-stock (Apple TV 4K): yes or no from the newest read, plus the latest confirmed restocks. Drawn by components/pages/GearQuestionPage.tsx. */
export default function Page() {
  return <GearQuestionPage product="apple-tv-4k" kind="back-in-stock" />;
}

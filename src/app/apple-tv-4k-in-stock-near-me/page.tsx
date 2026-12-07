import type { Metadata } from "next";
import { GearQuestionPage, gearQuestionMetadata } from "@/components/pages/GearQuestionPage";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return gearQuestionMetadata("apple-tv-4k", "near-me");
}

/** /apple-tv-4k-in-stock-near-me (Apple TV 4K): stores sorted by distance, with what each lists now. Drawn by components/pages/GearQuestionPage.tsx. */
export default function Page() {
  return <GearQuestionPage product="apple-tv-4k" kind="near-me" />;
}

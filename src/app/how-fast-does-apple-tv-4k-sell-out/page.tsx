import type { Metadata } from "next";
import { GearQuestionPage, gearQuestionMetadata } from "@/components/pages/GearQuestionPage";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return gearQuestionMetadata("apple-tv-4k", "sell-out-times");
}

/** /how-fast-does-apple-tv-4k-sell-out (Apple TV 4K): seconds a restock stays listed, with the sample. Drawn by components/pages/GearQuestionPage.tsx. */
export default function Page() {
  return <GearQuestionPage product="apple-tv-4k" kind="sell-out-times" />;
}

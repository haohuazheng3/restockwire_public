import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { routeCountry, routeCountryForPage } from "@/components/pages/locale";
import { GearQuestionPage, gearQuestionMetadata } from "@/components/pages/GearQuestionPage";
import { catalogFor } from "@/lib/apple/catalog";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[cc]/when-does-apple-homeview-restock">): Promise<Metadata> {
  const r = routeCountry((await params).cc);
  return r && !r.loc.native ? gearQuestionMetadata("homeview", "restock-times", r.c) : {};
}

/**
 * /{cc}/when-does-apple-homeview-restock: Apple HomeView restock hours for one other country, from its own Apple Stores. Served in the English
 * tree of a country whose stores carry the product; lib/seo/routes.ts returns the 404 for the rest before rendering.
 */
export default async function Page({ params }: PageProps<"/[cc]/when-does-apple-homeview-restock">) {
  const r = routeCountryForPage((await params).cc);
  if (!r || r.loc.native || catalogFor("homeview", r.c.cc).length === 0) notFound();
  return <GearQuestionPage product="homeview" kind="restock-times" country={r.c} />;
}

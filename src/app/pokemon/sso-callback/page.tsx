import type { Metadata } from "next";
import { SocialCallback } from "@/components/pokemon/SocialCallback";

export const metadata: Metadata = {
  title: "Pokémon sign-in",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const flow = typeof query.flow === "string" ? query.flow : "";
  return <SocialCallback flow={flow} cancelled={"error" in query || "error_code" in query} />;
}

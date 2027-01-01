import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { setupFromQuery, setupState, type SetupQuery } from "@/lib/pokemon/setup";
import { PokemonSetup } from "@/components/pokemon/PokemonSetup";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Set up Pokémon alerts",
  description: "Choose products and a price limit, pick a monthly plan, then verify your email.",
  robots: { index: false, follow: true },
};
export default async function Setup({ searchParams }: { searchParams: Promise<SetupQuery> }) {
  const [query, { userId }] = await Promise.all([searchParams, auth()]);
  if (userId) redirect(setupFromQuery(query, "/account/pokemon"));
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-2.5 px-4 py-3 max-[359px]:px-2.5 sm:gap-5 sm:py-7">
      <div className="order-1 flex min-h-10 items-center justify-between gap-2 text-sm text-accent sm:order-none">
        <Link href="/pokemon/us">← Pokémon stock</Link>
        <Link href="/pokemon/help">Help</Link>
      </div>
      <h1 className="display text-2xl min-[360px]:text-3xl sm:text-4xl">Set up Pokémon alerts</h1>
      <PokemonSetup initial={setupState(query)} cancelled={query.cancelled === "1"} />
      <p className="order-2 text-center text-sm text-ink-2">
        <a className="text-accent" href="/#notify">
          iPhone pickup alerts →
        </a>
      </p>
    </div>
  );
}

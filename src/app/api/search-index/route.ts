import { pokemonSearch } from "@/lib/pokemon/pages";
import { NextResponse } from "next/server";
export const dynamic = "force-static";

export function GET() {
  return NextResponse.json(pokemonSearch(), { headers: { "cache-control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800" } });
}

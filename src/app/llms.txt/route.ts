import { fastSeconds } from "@/lib/pokemon/guides";
import { tierLine } from "@/lib/tierLine";
import { costcoGuideLinks } from "@/lib/pokemon/costcoDirectory";
import { pokemonLinks, trackerIntro } from "@/lib/pokemon/pages";
import { goldLinks } from "@/lib/gold/seo";
import { gpuLinks } from "@/lib/gpu/seo";
import { psLinks } from "@/lib/ps5/seo";
import { SITE_DESCRIPTION } from "@/lib/seo/siteLd";

export const dynamic = "force-static";

export function GET() {
  const intro = "# RestockWire\n\n" + SITE_DESCRIPTION + "\n\n" + trackerIntro + "\n\n" + tierLine(fastSeconds) + "\n";
  return new Response(intro + psLinks(false) + "\n" + pokemonLinks(false) + costcoGuideLinks(false) + gpuLinks(false) + goldLinks(false), {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=0, s-maxage=3600" },
  });
}

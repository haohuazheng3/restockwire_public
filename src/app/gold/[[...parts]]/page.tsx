import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Content, liveKind } from "@/components/gold/Content";
import { goldBase, goldRoot, groupInfo, photo, shop } from "@/lib/gold/catalog";
import { listingOf, pageFor } from "@/lib/gold/pages";
import { report } from "@/lib/gold/report";
import { emptySnapshot, snapshot } from "@/lib/gold/snapshot";
import { pageDescription, schema } from "@/lib/gold/seo";
import "@/components/ps5/ps5.css";
import "@/components/gpu/gpu.css";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ parts?: string[] }> };
function resolve(parts: string[] = []) {
  if (parts.some((x) => !x || x.includes("/") || x.includes("\\"))) notFound();
  const p = pageFor([goldRoot, ...parts].join("/"));
  if (!p) notFound();
  return p;
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = resolve((await params).parts);
  const title = p.title,
    description = pageDescription(p),
    url = goldBase + p.path;
  // The picture is our own drawing of the group: no retailer or mint photo is ever used.
  const g = p.group ?? listingOf(p)?.group ?? (p.kind === "live" ? "oz-bars" : undefined);
  const images = g ? [{ url: goldBase + photo(g), alt: shop + " " + groupInfo[g].name.toLowerCase() + ", drawn" }] : undefined;
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      siteName: "RestockWire",
      type: p.kind === "guide" ? "article" : "website",
      locale: "en_US",
      images,
    },
    twitter: { card: "summary", title, description, images: images?.map((i) => i.url) },
    ...(process.env.NEXT_PUBLIC_INDEXABLE === "1"
      ? { robots: { index: true, follow: true, "max-snippet": -1, "max-image-preview": "large" } }
      : {}),
  };
}
export default async function Page({ params }: Props) {
  const p = resolve((await params).parts);
  // The index of guides and the guides without a table render from the catalog alone.
  const r = report(p, liveKind(p) ? await snapshot() : emptySnapshot());
  return (
    <>
      <Content r={r} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schema(r)).replace(/</g, "\\u003c") }}
      />
    </>
  );
}

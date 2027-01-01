import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Content, liveKind } from "@/components/gpu/Content";
import { cards, gpuBase, gpuRoot, photo } from "@/lib/gpu/catalog";
import { pageFor } from "@/lib/gpu/pages";
import { report } from "@/lib/gpu/report";
import { type Snapshot, snapshot } from "@/lib/gpu/snapshot";
import { pageDescription, schema } from "@/lib/gpu/seo";
import "@/components/ps5/ps5.css";
import "@/components/gpu/gpu.css";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ parts?: string[] }> };
function resolve(parts: string[] = []) {
  if (parts.some((x) => !x || x.includes("/") || x.includes("\\"))) notFound();
  const p = pageFor([gpuRoot, ...parts].join("/"));
  if (!p) notFound();
  return p;
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = resolve((await params).parts);
  const title = p.title,
    description = pageDescription(p),
    url = gpuBase + p.path;
  // The picture is our own drawing of the card: no retailer or maker photo is ever used.
  const images =
    p.model && !p.otherModel
      ? [{ url: gpuBase + photo(p.model), alt: cards[p.model].name + " graphics card, drawn" }]
      : undefined;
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
  // Guides without a live table, the plan page and the index of buying options render from the catalog alone.
  const data: Snapshot = liveKind(p) ? await snapshot() : { current: new Map(), past: [], restocks: [], at: 0 };
  const r = report(p, data);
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

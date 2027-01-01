import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Content, liveKind } from "@/components/ps5/Content";
import { psBase, psRoot, photo, label } from "@/lib/ps5/catalog";
import { pageFor } from "@/lib/ps5/pages";
import { report } from "@/lib/ps5/report";
import { snapshot, type Snapshot } from "@/lib/ps5/snapshot";
import { pageDescription, schema } from "@/lib/ps5/seo";
import "@/components/ps5/ps5.css";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ parts?: string[] }> };
function resolve(parts: string[] = []) {
  if (parts.some((x) => !x || x.includes("/") || x.includes("\\"))) notFound();
  const p = pageFor([psRoot, ...parts].join("/"));
  if (!p) notFound();
  return p;
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = resolve((await params).parts);
  const title = p.title,
    description = pageDescription(p),
    url = psBase + p.path;
  const images = p.model ? [{ url: psBase + photo(p.model), alt: label(p.model) }] : undefined;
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
  const data: Snapshot = liveKind(p)
    ? await snapshot(p.geo?.store, !!p.geo)
    : { current: new Map(), past: [], localFinds: [], at: 0 };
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

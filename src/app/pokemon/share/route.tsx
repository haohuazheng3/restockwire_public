import { LogoMark } from "@/components/site/Logo";
import { ImageResponse } from "next/og";
import { pageMap } from "@/lib/pokemon/pages";

// Render only known titles. Shared images never cache a price or an availability claim.
export function GET(request: Request) {
  const path = new URL(request.url).searchParams.get("page");
  const page = path === "/" ? { kind: "tracker", title: "Pokémon card restock alerts & US stock tracker" } as const : pageMap.get(path ?? "");
  if (!page) return new Response("Unknown page", { status: 404 });
  const heading = page.title.split(" | ")[0];
  const label =
    page.kind === "tracker" ? "Stock checks · Prices · Restock history" :
    page.kind === "buyer" || page.kind === "buying" ? "Buying guide" :
    ["retailerHistory", "history", "sellout"].includes(page.kind) ? "Restock history" :
    page.kind === "retailer"
      ? page.listing
        ? "Monitored listing"
        : "Manual buying guide"
      : page.plan || page.kind === "plans"
        ? "Monthly plans"
        : page.topic || page.kind === "help"
          ? "Membership help"
          : "Online stock";
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        padding: "64px 72px",
        color: "#1d1d1f",
        background: "linear-gradient(145deg, #ffffff 5%, #edf5ff 100%)",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 20, fontWeight: 700, fontSize: 38 }}>
        <LogoMark size={58} />
        <span>RestockWire</span>
      </div>
      <div
        style={{
          display: "flex",
          fontSize: heading.length > 75 ? 58 : heading.length > 55 ? 66 : 76,
          fontWeight: 700,
          letterSpacing: -2,
          lineHeight: 1.08,
          maxWidth: 1056,
        }}
      >
        {heading}
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderTop: "2px solid #c9d5e5",
          paddingTop: 28,
          fontSize: 29,
        }}
      >
        <span style={{ color: "#0062bf" }}>{label}</span>
        <span>Pokémon TCG · United States</span>
      </div>
    </div>,
    { width: 1200, height: 630, headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
}

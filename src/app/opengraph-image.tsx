import { LogoMark } from "@/components/site/Logo";
import { ImageResponse } from "next/og";
export const runtime = "edge";
export const alt = "RestockWire — Live stock alerts";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export default function OG() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "linear-gradient(180deg, #ffffff 0%, #f5f5f7 100%)", color: "#1d1d1f", fontFamily: "sans-serif" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 36, fontWeight: 700 }}>
        <LogoMark size={60} />
        <span>RestockWire</span>
      </div>
      <div style={{ fontSize: 68, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2, maxWidth: 1000 }}>Know when it’s back in stock.</div>
      <div style={{ fontSize: 30, color: "#6e6e73" }}>Pokémon TCG stock and alerts</div>
    </div>,
    size,
  );
}

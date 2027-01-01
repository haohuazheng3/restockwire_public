/**
 * The three cards, drawn by RestockWire. No photograph, no maker's design and no trade mark is used: the
 * pictures under public/gpu are rendered from these vectors by scripts/gpu-art.tsx.
 *
 * They are drawn to one scale, and what tells them apart on a desk is what is drawn: the RTX 5090 is the
 * longest and the thickest and carries three fans, the RTX 5080 is a little shorter and thinner with three
 * fans, and the RTX 5070 is a short two-fan card.
 */
import type { Model } from "@/lib/gpu/catalog";

type Shape = { length: number; height: number; depth: number; fans: number };
export const shapes: Record<Model, Shape> = {
  "5090": { length: 520, height: 206, depth: 60, fans: 3 },
  "5080": { length: 488, height: 198, depth: 46, fans: 3 },
  "5070": { length: 392, height: 182, depth: 32, fans: 2 },
};
const EDGE = "#4a505c";
const n = (v: number) => Math.round(v * 10) / 10;
const BLADES = 9;

function Fan({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const hub = r * 0.26;
  const blade = `M0 ${n(-hub)}Q${n(r * 0.28)} ${n(-r * 0.55)} ${n(r * 0.1)} ${n(-r * 0.93)}A${n(r * 0.935)} ${n(r * 0.935)} 0 0 1 ${n(r * 0.5)} ${n(-r * 0.79)}Q${n(r * 0.42)} ${n(-r * 0.42)} ${n(hub * 0.9)} ${n(-hub * 0.45)}Z`;
  return (
    <g data-name="fan" transform={`translate(${n(cx)} ${n(cy)})`}>
      <circle r={n(r)} fill="#0b0c0f" stroke="#59606c" strokeWidth="2" />
      {Array.from({ length: BLADES }, (_, i) => (
        <path
          key={i}
          d={blade}
          transform={`rotate(${(i * 360) / BLADES})`}
          fill="#2c3039"
          stroke="#4a505b"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />
      ))}
      <circle r={n(r * 0.935)} fill="none" stroke="#3d424d" strokeWidth="2.2" />
      <circle r={n(hub)} fill="#1a1c22" stroke="#6b717d" strokeWidth="1.4" />
      <circle r={n(hub * 0.46)} fill="none" stroke="#9aa0ad" strokeWidth="1" />
    </g>
  );
}

function Card({ model, id }: { model: Model; id: string }) {
  const { length: L, height: H, depth, fans } = shapes[model];
  // The card is seen from the front, a little from above and from the bracket end.
  const dx = depth * 0.78,
    dy = depth * 0.5;
  const pad = 16;
  const r = Math.min(H * 0.41, (L - 2 * pad) / (2 * fans) - 3);
  const centers = Array.from({ length: fans }, (_, i) => pad + ((L - 2 * pad) * (2 * i + 1)) / (2 * fans));
  const slots = Math.max(2, Math.round(depth / 15));
  const onTop = (x: number, u: number) => `${n(x - dx * u)} ${n(-dy * u)}`;
  const fins = Array.from({ length: Math.floor((L - 40) / 9) }, (_, i) => 22 + i * 9);
  const plug = L * 0.6;
  const long = Math.min(196, L * 0.44);
  return (
    <g data-name="card">
      <ellipse cx={n((L - dx) / 2)} cy={H + 34} rx={n((L + dx) / 2)} ry="9" fill="#0b1220" opacity="0.1" />
      <g data-name="fingers">
        <rect x="26" y={H - 2} width="30" height="16" fill="#c9a544" />
        <rect x="64" y={H - 2} width={n(long)} height="16" fill="#c9a544" />
        {Array.from({ length: Math.floor((long + 38) / 6) }, (_, i) => 29 + i * 6)
          .filter((x) => x < 54 || x > 66)
          .map((x) => (
            <path key={x} d={`M${x} ${H + 3}v10`} stroke="#8a6f25" strokeWidth="1" />
          ))}
      </g>
      <path
        data-name="bracket"
        d={`M0 -7L${n(-dx)} ${n(-dy - 7)}L${n(-dx)} ${n(H - dy + 18)}L0 ${H + 18}Z`}
        fill={`url(#${id}-steel)`}
        stroke="#a3a9b4"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <g transform={`matrix(${n(-dx)} ${n(-dy)} 0 1 0 0)`} fill="#1b1e24">
        {Array.from({ length: slots }, (_, k) =>
          k === slots - 1
            ? [18, 62, 106, 150].map((y, port) => (
                <rect
                  key={k + "-" + y}
                  data-name="port"
                  x={n((k + 0.24) / slots)}
                  y={y}
                  width={n(0.52 / slots)}
                  height={port === 3 ? 22 : 30}
                />
              ))
            : Array.from({ length: Math.floor((H - 24) / 13) }, (_, row) => (
                <rect
                  key={k + "-" + row}
                  data-name="vent"
                  x={n((k + 0.2) / slots)}
                  y={14 + row * 13}
                  width={n(0.6 / slots)}
                  height="6"
                  opacity="0.75"
                />
              )),
        )}
      </g>
      <path
        data-name="top"
        d={`M0 0L${L} 0L${onTop(L, 1)}L${onTop(0, 1)}Z`}
        fill={`url(#${id}-top)`}
        stroke={EDGE}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <g stroke="#666c78" strokeWidth="1" opacity="0.55">
        {fins.map((x) => (
          <path key={x} d={`M${onTop(x, 0.06)}L${onTop(x, 0.94)}`} />
        ))}
      </g>
      <path
        d={`M${onTop(10, 0.34)}L${onTop(L - 10, 0.34)}L${onTop(L - 10, 0.66)}L${onTop(10, 0.66)}Z`}
        fill="#1c1f25"
        stroke="#3a3f49"
        strokeWidth="0.8"
      />
      <path
        data-name="light"
        d={`M${onTop(L * 0.1, 0.5)}L${onTop(L * 0.5, 0.5)}`}
        stroke="#e8eef8"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        data-name="power"
        d={`M${onTop(plug, 0.22)}L${onTop(plug + 34, 0.22)}L${onTop(plug + 34, 0.78)}L${onTop(plug, 0.78)}Z`}
        fill="#08090b"
        stroke="#7a808c"
        strokeWidth="1"
      />
      <rect
        data-name="shroud"
        width={L}
        height={H}
        rx="11"
        fill={`url(#${id}-front)`}
        stroke={EDGE}
        strokeWidth="1.5"
      />
      <path d={`M12 1.6H${L - 12}`} stroke="#7b818d" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
      <path d={`M0 30L30 0H11Q0 0 0 11Z`} fill="#3b404a" />
      <path d={`M${L} ${H - 30}L${L - 30} ${H}H${L - 11}Q${L} ${H} ${L} ${H - 11}Z`} fill="#3b404a" />
      {centers.slice(1).map((cx, i) => {
        const mid = (cx + centers[i]) / 2;
        return (
          <g key={mid} stroke="#565c68" strokeWidth="1.6" strokeLinecap="round">
            <path d={`M${n(mid)} 12V${n(H * 0.24)}`} />
            <path d={`M${n(mid)} ${n(H * 0.76)}V${H - 12}`} />
          </g>
        );
      })}
      {centers.map((cx) => (
        <Fan key={cx} cx={cx} cy={H / 2} r={r} />
      ))}
      <path
        d={`M${n(L * 0.62)} ${H - 7}H${L - 40}`}
        stroke="#aeb4c0"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.8"
      />
    </g>
  );
}

/**
 * `wide` keeps everything inside the middle band of a square, because the page shows that band;
 * `thumb` fills a small square tile. All three cards share one scale, so the short card looks short.
 */
export function GpuArt({ model, view = "wide" }: { model: Model; view?: "wide" | "thumb" }) {
  const id = "gpu-" + model + "-" + view;
  const wide = view === "wide";
  const size = wide ? 600 : 256;
  const scale = wide ? 0.86 : 0.43;
  const { length, height, depth } = shapes[model];
  const dx = depth * 0.78,
    dy = depth * 0.5;
  const left = size / 2 - (scale * (length - dx)) / 2;
  const top = size / 2 - (scale * (height + 18 - dy - 7)) / 2;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <defs>
        <linearGradient id={id + "-front"} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#30343d" />
          <stop offset="1" stopColor="#14161a" />
        </linearGradient>
        <linearGradient id={id + "-top"} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#454a55" />
          <stop offset="1" stopColor="#2a2d35" />
        </linearGradient>
        <linearGradient id={id + "-steel"} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f2f4f7" />
          <stop offset="0.5" stopColor="#d5d9e0" />
          <stop offset="1" stopColor="#b9bec8" />
        </linearGradient>
      </defs>
      <rect width={size} height={size} fill="#ffffff" />
      <g transform={`translate(${n(left)} ${n(top)}) scale(${scale})`}>
        <Card model={model} id={id} />
      </g>
    </svg>
  );
}

/**
 * The four gold groups, drawn by RestockWire. No photograph, no mint's design and no trade mark is used: the
 * pictures under public/gold are rendered from these vectors by scripts/gold-art.tsx.
 *
 * What tells the groups apart is what is drawn: one ounce bar sealed in an assay card, three small bars of
 * rising size, a cast bar with a second one under it, and two plain coins with a reeded edge.
 */
import type { ReactNode } from "react";
import type { Group } from "@/lib/gold/catalog";

const EDGE = "#a77a1f";
const DEEP = "#8b6216";
const INK = "#94691a";
function Defs() {
  return (
    <defs>
      <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fbeeb4" />
        <stop offset="0.32" stopColor="#ecc968" />
        <stop offset="0.62" stopColor="#d3a23a" />
        <stop offset="1" stopColor="#f0d57e" />
      </linearGradient>
      <linearGradient id="gold-top" x1="0" y1="0" x2="1" y2="0.6">
        <stop offset="0" stopColor="#fdf3c6" />
        <stop offset="0.55" stopColor="#efd078" />
        <stop offset="1" stopColor="#e2b850" />
      </linearGradient>
      <linearGradient id="gold-side" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#d9aa42" />
        <stop offset="1" stopColor="#b98726" />
      </linearGradient>
      <linearGradient id="gold-end" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#b98726" />
        <stop offset="1" stopColor="#96690f" />
      </linearGradient>
      <radialGradient id="coin" cx="0.38" cy="0.32" r="0.8">
        <stop offset="0" stopColor="#fdf2c2" />
        <stop offset="0.45" stopColor="#ecc968" />
        <stop offset="0.8" stopColor="#cf9d36" />
        <stop offset="1" stopColor="#b98726" />
      </radialGradient>
      <linearGradient id="card" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffffff" />
        <stop offset="1" stopColor="#eef1f5" />
      </linearGradient>
      <radialGradient id="shade" cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor="#1b2230" stopOpacity="0.28" />
        <stop offset="1" stopColor="#1b2230" stopOpacity="0" />
      </radialGradient>
    </defs>
  );
}
const font = "Helvetica, Arial, sans-serif";
/** Letters pressed into metal: a light edge under a darker face. */
function Stamp({ x, y, size, children, spacing = 0, weight = 700 }: { x: number; y: number; size: number; children: ReactNode; spacing?: number; weight?: number }) {
  const shared = { textAnchor: "middle" as const, fontFamily: font, fontSize: size, fontWeight: weight, letterSpacing: spacing };
  return (
    <g>
      <text x={x + size * 0.035} y={y + size * 0.05} fill="#fff7d6" opacity="0.85" {...shared}>
        {children}
      </text>
      <text x={x} y={y} fill={INK} {...shared}>
        {children}
      </text>
    </g>
  );
}
/** A pressed bar seen from the front: a bevelled rim, the weight and the fineness stamped into it. */
function Bar({ x, y, w, h, weight, id }: { x: number; y: number; w: number; h: number; weight: string; id: string }) {
  const rx = Math.min(w, h) * 0.09,
    cx = x + w / 2,
    unit = w / 170;
  return (
    <g data-name="bar">
      <clipPath id={id}>
        <rect x={x} y={y} width={w} height={h} rx={rx} />
      </clipPath>
      <rect x={x} y={y} width={w} height={h} rx={rx} fill="url(#gold)" stroke={EDGE} strokeWidth="2" />
      <g clipPath={`url(#${id})`}>
        <polygon points={`${x - w * 0.1},${y + h * 0.42} ${x + w * 0.62},${y - h * 0.05} ${x + w * 0.86},${y - h * 0.05} ${x - w * 0.1},${y + h * 0.62}`} fill="#ffffff" opacity="0.2" />
        <polygon points={`${x + w * 0.2},${y + h * 1.05} ${x + w * 1.1},${y + h * 0.5} ${x + w * 1.1},${y + h * 0.58} ${x + w * 0.32},${y + h * 1.05}`} fill="#ffffff" opacity="0.13" />
      </g>
      <rect x={x + 7 * unit} y={y + 7 * unit} width={w - 14 * unit} height={h - 14 * unit} rx={rx * 0.7} fill="none" stroke="#fff6d2" strokeWidth={1.6 * unit} opacity="0.8" />
      <rect x={x + 10 * unit} y={y + 10 * unit} width={w - 20 * unit} height={h - 20 * unit} rx={rx * 0.6} fill="none" stroke={EDGE} strokeWidth={1.1 * unit} opacity="0.55" />
      <Stamp x={cx} y={y + h * 0.3} size={15 * unit} spacing={3 * unit}>
        FINE GOLD
      </Stamp>
      <line x1={x + w * 0.24} x2={x + w * 0.76} y1={y + h * 0.36} y2={y + h * 0.36} stroke={INK} strokeWidth={1.2 * unit} opacity="0.6" />
      <Stamp x={cx} y={y + h * 0.56} size={40 * unit}>
        {weight}
      </Stamp>
      <Stamp x={cx} y={y + h * 0.72} size={21 * unit} spacing={1.5 * unit}>
        999.9
      </Stamp>
      <Stamp x={cx} y={y + h * 0.86} size={9.5 * unit} spacing={2 * unit} weight={600}>
        No. 000000
      </Stamp>
    </g>
  );
}
function Shade({ cx, cy, rx, ry }: { cx: number; cy: number; rx: number; ry: number }) {
  return <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="url(#shade)" />;
}
function OunceBar() {
  const lines = [0, 1, 2, 3];
  return (
    <g>
      <Shade cx={300} cy={548} rx={190} ry={20} />
      <rect x={138} y={58} width={324} height={480} rx={24} fill="url(#card)" stroke="#d3d8e0" strokeWidth="2" />
      {/* The fine curved lines a certificate card is printed with. */}
      <g fill="none" stroke="#e4c36a" strokeWidth="1" opacity="0.55">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <path key={i} d={`M150 ${110 + i * 9}Q300 ${60 + i * 9} 450 ${110 + i * 9}`} />
        ))}
      </g>
      <rect x={196} y={110} width={208} height={294} rx={20} fill="#f4f6f9" stroke="#d9dde4" strokeWidth="1.5" />
      <Bar x={214} y={126} w={172} h={262} weight="1 oz" id="clip-oz" />
      <text x={300} y={438} textAnchor="middle" fontFamily={font} fontSize="13" fontWeight="700" letterSpacing="3.2" fill="#5d6675">
        ASSAY CERTIFICATE
      </text>
      {lines.map((i) => (
        <rect key={i} x={176} y={456 + i * 14} width={i === 3 ? 96 : 150} height={5} rx={2.5} fill="#d7dce4" />
      ))}
      {/* A plain seal: rings and a tick. */}
      <g transform="translate(394 484)">
        <circle r={30} fill="url(#coin)" stroke={EDGE} strokeWidth="1.5" />
        <circle r={23} fill="none" stroke="#fff4c8" strokeWidth="1.4" opacity="0.9" />
        <path d="m-11 1 7 8 15-17" fill="none" stroke={DEEP} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </g>
  );
}
function SmallBars() {
  return (
    <g>
      <Shade cx={300} cy={470} rx={236} ry={22} />
      <Bar x={82} y={278} w={112} h={170} weight="5 g" id="clip-s1" />
      <Bar x={216} y={222} w={148} h={226} weight="10 g" id="clip-s2" />
      <Bar x={386} y={156} w={190 - 58} h={292} weight="25 g" id="clip-s3" />
    </g>
  );
}
/** A cast bar seen from above its long side: a top face, the long side and the short end. */
function Cast({ dx, dy, weight }: { dx: number; dy: number; weight?: string }) {
  return (
    <g data-name="cast" transform={`translate(${dx} ${dy})`}>
      <polygon points="96,236 372,176 486,246 210,312" fill="url(#gold-top)" stroke={EDGE} strokeWidth="2" strokeLinejoin="round" />
      <polygon points="210,312 486,246 486,330 210,400" fill="url(#gold-side)" stroke={EDGE} strokeWidth="2" strokeLinejoin="round" />
      <polygon points="96,236 210,312 210,400 96,320" fill="url(#gold-end)" stroke={EDGE} strokeWidth="2" strokeLinejoin="round" />
      <polygon points="120,238 366,185 392,201 146,255" fill="#ffffff" opacity="0.28" />
      <polygon points="210,318 486,252 486,262 210,329" fill="#fff3c2" opacity="0.5" />
      {weight && (
        <g transform="matrix(0.977 -0.212 0.832 0.555 280 236)">
          <Stamp x={0} y={-24} size={13} spacing={3}>
            FINE GOLD
          </Stamp>
          <Stamp x={0} y={18} size={40}>
            {weight}
          </Stamp>
          <Stamp x={0} y={44} size={17} spacing={1.5}>
            999.9
          </Stamp>
        </g>
      )}
    </g>
  );
}
function LargeBars() {
  return (
    <g>
      <Shade cx={312} cy={486} rx={250} ry={26} />
      <Cast dx={34} dy={78} />
      <Cast dx={0} dy={-6} weight="100 g" />
    </g>
  );
}
/** A coin with a reeded edge, rings and rays. No mint's design: nothing on it belongs to a real coin. */
function Coin({ cx, cy, r, face }: { cx: number; cy: number; r: number; face: boolean }) {
  const rays = 24;
  return (
    <g data-name="coin" transform={`translate(${cx} ${cy})`}>
      <circle r={r} fill="url(#coin)" stroke={DEEP} strokeWidth="2" />
      <circle r={r - 6} fill="none" stroke={DEEP} strokeWidth="9" strokeDasharray="2.2 3.4" opacity="0.55" />
      <circle r={r - 13} fill="none" stroke="#fff4c8" strokeWidth="2" opacity="0.9" />
      <circle r={r - 17} fill="none" stroke={EDGE} strokeWidth="1.4" opacity="0.7" />
      {face && (
        <>
          <Stamp x={0} y={-r * 0.6} size={r * 0.105} spacing={r * 0.03}>
            FINE GOLD
          </Stamp>
          <g stroke={INK} strokeWidth="2.4" strokeLinecap="round" opacity="0.75">
            {Array.from({ length: rays }, (_, i) => {
              const a = (i * Math.PI * 2) / rays,
                inner = r * 0.2,
                outer = r * (i % 2 ? 0.4 : 0.5);
              return (
                <line
                  key={i}
                  x1={Math.round(Math.cos(a) * inner * 10) / 10}
                  y1={Math.round(Math.sin(a) * inner * 10) / 10}
                  x2={Math.round(Math.cos(a) * outer * 10) / 10}
                  y2={Math.round(Math.sin(a) * outer * 10) / 10}
                />
              );
            })}
          </g>
          <circle r={r * 0.15} fill="#f7df92" stroke={INK} strokeWidth="2" />
          <Stamp x={0} y={r * 0.7} size={r * 0.2}>
            1 oz
          </Stamp>
          <Stamp x={0} y={r * 0.84} size={r * 0.085} spacing={r * 0.02} weight={600}>
            999.9
          </Stamp>
        </>
      )}
      <path d={`M${-r * 0.72} ${-r * 0.5}A${r * 0.88} ${r * 0.88} 0 0 1 ${r * 0.1} ${-r * 0.87}`} fill="none" stroke="#ffffff" strokeWidth={r * 0.05} strokeLinecap="round" opacity="0.5" />
    </g>
  );
}
function Coins() {
  return (
    <g>
      <Shade cx={300} cy={500} rx={240} ry={24} />
      <Coin cx={392} cy={252} r={150} face={false} />
      <Coin cx={246} cy={318} r={172} face />
    </g>
  );
}
export function GoldArt({ group }: { group: Group }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">
      <Defs />
      <rect width="600" height="600" fill="#ffffff" />
      {group === "oz-bars" ? <OunceBar /> : group === "small-bars" ? <SmallBars /> : group === "large-bars" ? <LargeBars /> : <Coins />}
    </svg>
  );
}

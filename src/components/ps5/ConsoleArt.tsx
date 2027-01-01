/**
 * The three consoles, drawn from the hardware itself. No photograph and no trade mark is used:
 * the pictures under public/ps5 are rendered from these vectors by scripts/ps5-art.tsx.
 *
 * What tells them apart on a shelf is what is drawn: the Slim has one seam across its side cover,
 * the Disc edition adds the drive bulge with its slot low on the far side, and the Pro is taller
 * and carries three black stripes where the Slim has its seam.
 */
import type { Model } from "@/lib/ps5/catalog";

const INK = "#15171c";
const EDGE = "#bfc5cf";
const GLOW = "#3f7cff";
/** The Pro stands 388 mm tall, the Slim 358 mm. */
const PRO_TALL = 388 / 358;
/** The console is drawn in a 190 by 440 box that stands on y = 440. */
const BASE = 440;

const SHELL =
  "M22 70Q21 56 33 49L113 4Q120 0 121 9C125 100 134 220 142 424Q143 440 128 440L16 440Q0 440 1 424C5 300 14 170 22 70Z";
const FAR = "M172 22L184 14Q188 12 188 18C187 70 183 120 177 158L165 166C168 120 171 70 172 22Z";
/** Below the seam the far cover shows as a thin strip beside the light bar. */
const FAR_LOW = "M166 174L177 166L176 434Q176 440 170 440L164 440Z";
const CORE = "M112 10Q142 36 174 18L165 166L164 440L130 440Z";
const DRIVE = "M164 250L180 242Q189 240 189 250L187 428Q187 440 176 440L163 440Z";
const seam = (drop: number) => `M133 ${148 + drop}Q72 ${189 + drop} 4 ${222 + drop}`;
const farSeam = (drop: number) => `M160 ${141 + drop}L192 ${129 + drop}`;
const STRIPES = [0, 9.6, 19.2];

function Console({ model, id }: { model: Model; id: string }) {
  const pro = model === "pro";
  return (
    <g data-name="console">
      <ellipse cx="92" cy={BASE + 4} rx="88" ry="6" fill="#0b1220" opacity="0.1" />
      <g transform={pro ? `translate(0 ${BASE}) scale(1 ${PRO_TALL}) translate(0 ${-BASE})` : undefined}>
        <path d={CORE} fill={`url(#${id}-core)`} />
        <path d="M150 322v9M150 342v9" stroke="#444955" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M122 16C125 70 128 112 131 146" stroke={GLOW} strokeWidth="1.6" strokeLinecap="round" fill="none" />
        <path d={FAR} fill={`url(#${id}-shell)`} stroke={EDGE} strokeWidth="1.5" strokeLinejoin="round" />
        <path d={FAR_LOW} fill={`url(#${id}-shell)`} stroke={EDGE} strokeWidth="1.2" strokeLinejoin="round" />
        <path d="M164.6 176L163 436" stroke={GLOW} strokeWidth="2.2" strokeLinecap="round" />
        {pro && (
          <g clipPath={`url(#${id}-far)`} data-name="far-stripes">
            {STRIPES.map((drop) => (
              <path key={drop} d={farSeam(drop)} stroke={INK} strokeWidth="6.4" />
            ))}
          </g>
        )}
        {model === "disc" && (
          <g data-name="drive">
            <path d={DRIVE} fill={`url(#${id}-shell)`} stroke={EDGE} strokeWidth="1.5" strokeLinejoin="round" />
            <path d="M175.5 262L174 420" stroke={INK} strokeWidth="3" strokeLinecap="round" />
          </g>
        )}
        <path d={SHELL} fill={`url(#${id}-shell)`} stroke={EDGE} strokeWidth="1.5" strokeLinejoin="round" />
        <g clipPath={`url(#${id}-near)`} fill="none" stroke={INK}>
          {pro ? (
            STRIPES.map((drop) => <path key={drop} data-name="stripe" d={seam(drop - 6)} strokeWidth="6.4" />)
          ) : (
            <path data-name="seam" d={seam(0)} strokeWidth="4.6" />
          )}
        </g>
      </g>
    </g>
  );
}

/** The controller that ships in every box, seen from above: white shell, black inner faces, two sticks. */
function Controller() {
  return (
    <g data-name="controller">
      <ellipse cx="80" cy="112" rx="78" ry="5" fill="#0b1220" opacity="0.08" />
      <path
        d="M36 6Q80 -1 124 6Q143 8 150 24C158 46 166 76 164 92Q162 108 149 108Q140 108 134 96L120 66Q80 58 40 66L26 96Q20 108 11 108Q-2 108 -4 92C-6 76 2 46 10 24Q17 8 36 6Z"
        fill="#fbfbfc"
        stroke={EDGE}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M44 40Q80 32 116 40L133 62Q146 80 150 98Q147 107 139 103L120 66Q80 58 40 66L21 103Q13 107 10 98Q14 80 27 62Z"
        fill={INK}
      />
      <path d="M52 7L108 7L101 35Q80 31 59 35Z" fill="#f3f5f8" stroke={EDGE} strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M52.5 8L59 34M107.5 8L101 34" stroke={GLOW} strokeWidth="1.7" strokeLinecap="round" />
      {[57, 103].map((cx) => (
        <g key={cx}>
          <circle cx={cx} cy="52" r="10" fill="#0c0d11" stroke="#4b505c" strokeWidth="1.6" />
          <circle cx={cx} cy="52" r="5" fill="none" stroke="#2f333c" strokeWidth="1.2" />
        </g>
      ))}
      <path d="M27 19v18M18 28h18" stroke="#d3d8e0" strokeWidth="6" strokeLinecap="round" />
      {[
        [133, 19],
        [133, 37],
        [124, 28],
        [142, 28],
      ].map(([cx, cy]) => (
        <circle key={cx + "-" + cy} cx={cx} cy={cy} r="3.5" fill="#eef0f4" stroke="#b4bac5" strokeWidth="1.1" />
      ))}
    </g>
  );
}

/**
 * `wide` keeps everything inside the middle band of a square, because the page shows that band;
 * `thumb` fills a small square tile.
 */
export function ConsoleArt({ model, view = "wide" }: { model: Model; view?: "wide" | "thumb" }) {
  const id = "ps-" + model + "-" + view;
  const wide = view === "wide";
  const size = wide ? 600 : 256;
  const scale = wide ? 0.565 : 0.455;
  const floor = wide ? 435 : 240;
  const left = wide ? 154 : 22;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <defs>
        <linearGradient id={id + "-shell"} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.6" stopColor="#f6f7f9" />
          <stop offset="1" stopColor="#e4e7ec" />
        </linearGradient>
        <linearGradient id={id + "-core"} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0e0f13" />
          <stop offset="1" stopColor="#262a33" />
        </linearGradient>
        <clipPath id={id + "-near"}>
          <path d={SHELL} />
        </clipPath>
        <clipPath id={id + "-far"}>
          <path d={FAR} />
        </clipPath>
      </defs>
      <rect width={size} height={size} fill="#ffffff" />
      <g transform={`translate(${left} ${floor - BASE * scale}) scale(${scale})`}>
        <Console model={model} id={id} />
      </g>
      <g transform={wide ? "translate(306 338) scale(0.9)" : "translate(126 166) scale(0.66)"}>
        <Controller />
      </g>
    </svg>
  );
}

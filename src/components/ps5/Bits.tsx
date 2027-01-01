import type { ReactNode } from "react";
import Image from "next/image";
import { type Model, type Plan, type Seller, fastChecksTag, label, photo, psRoot, planName } from "@/lib/ps5/catalog";
const marks = {
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 6-2.5 6-2.5 9h17C20.5 14 18 14 18 8Z" />
      <path d="M10 20q2 2 4 0" />
    </>
  ),
  check: <path d="m5 12 4 4 10-10" />,
  cross: <path d="m6 6 12 12M6 18 18 6" />,
  back: <path d="m14 6-6 6 6 6" />,
  next: <path d="m10 6 6 6-6 6" />,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  shipping: (
    <>
      <path d="M3 16V6h11v10M14 9h4l3 5v2h-1m-5 0H9m-6 0h1" />
      <circle cx="6.5" cy="16.5" r="2.5" />
      <circle cx="17.5" cy="16.5" r="2.5" />
    </>
  ),
  pickup: (
    <>
      <path d="M5 8h14l1 13H4L5 8Z" />
      <path d="M9 10V6a3 3 0 0 1 6 0v4" />
    </>
  ),
  "in-store": (
    <>
      <path d="m3 9 2-5h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM5 13v7h14v-7M10 20v-5h4v5" />
    </>
  ),
  queue: (
    <>
      <path d="M6 3h12M6 21h12M7 3v3c0 4 5 5 5 6s-5 2-5 6v3m10-18v3c0 4-5 5-5 6s5 2 5 6v3M9 18h6" />
    </>
  ),
  site: (
    <>
      <path d="M20 10c0 5-8 12-8 12s-8-7-8-12a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.8" />
    </>
  ),
  price: (
    <>
      <path d="M4 4h9l8 8-9 9-8-8Z" />
      <circle cx="9" cy="9" r="1" />
    </>
  ),
  history: (
    <>
      <path d="M3 11a9 9 0 1 1 2.6 7M3 5v6h6M12 7v5l3 2" />
    </>
  ),
  compare: <path d="M3 8h17l-4-4M21 16H4l4 4" />,
  consoles: (
    <>
      <rect x="4" y="3" width="8" height="18" rx="2" />
      <path d="M7 17h2m7-10h4v14h-4z" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 5 5" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m4 7 8 6 8-6" />
    </>
  ),
  phone: (
    <>
      <rect x="6" y="2" width="12" height="20" rx="3" />
      <path d="M11 18h2" />
    </>
  ),
  bolt: <path d="m13 2-9 12h7l-1 8 10-12h-8z" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 2.5v.1" />
    </>
  ),
  edit: (
    <>
      <path d="m4 15 12-12a3 3 0 0 1 4 4L8 19l-5 1Zm10-10 4 4" />
    </>
  ),
  filter: (
    <>
      <path d="M3 8h5m4 0h9M3 16h9m4 0h5" />
      <circle cx="10" cy="8" r="2" />
      <circle cx="14" cy="16" r="2" />
    </>
  ),
};
export type IconName = keyof typeof marks;
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      {marks[name]}
    </svg>
  );
}
export function ConsoleImage({ model, priority = false }: { model: Model; priority?: boolean }) {
  return (
    <span className="ps-art">
      <Image
        src={photo(model)}
        width={600}
        height={600}
        alt={label(model) + " console, controller and retail box"}
        unoptimized
        loading={priority ? "eager" : "lazy"}
      />
    </span>
  );
}
export type Seed = {
  m?: Model;
  s?: Seller;
  local?: string;
  zip?: string;
  plan?: Plan;
  route?: import("@/lib/ps5/catalog").Route;
};
export function setupURL(seed: Seed = {}) {
  const q = new URLSearchParams({ setup: "start" });
  if (seed.m) q.set("model", seed.m);
  if (seed.s) q.set("shop", seed.s);
  if (seed.local) q.set("store", seed.local);
  if (seed.route) q.set("method", seed.route);
  if (seed.zip && seed.local) q.set("area", seed.zip);
  if (seed.plan) q.set("plan", String(seed.plan));
  return psRoot + "?" + q;
}
export function SetupLink({
  seed,
  children = "Set up alerts",
  small = false,
}: {
  seed?: Seed;
  children?: ReactNode;
  small?: boolean;
}) {
  return (
    <a
      data-ps-setup=""
      data-store-zip={seed?.zip}
      className={"btn btn-primary ps-cta" + (small ? " btn-sm" : "")}
      href={setupURL(seed)}
    >
      <Icon name="bell" size={16} />
      {children}
    </a>
  );
}
export const plans = [5, 8] as const;
export function PlanCard({ tier, children }: { tier: Plan; children: ReactNode }) {
  return (
    <article className="ps-plan">
      <div className="ps-between">
        <h3>{planName(tier)}</h3>
        <Icon name={tier === 8 ? "site" : "shipping"} size={21} />
      </div>
      <p className="ps-amount">
        <strong>${tier}</strong> / month
      </p>
      <ul className="ps-includes">
        {(tier === 5
          ? ["All three PS5 models", fastChecksTag, "Price limits & queue alerts", "Email & Phone Push"]
          : ["Everything in Standard", "Up to 3 eligible stores", "Pickup & in-store alerts", "Within 10 or 25 miles"]
        ).map((t) => (
          <li key={t}>
            <Icon name="check" size={16} />
            {t}
          </li>
        ))}
      </ul>
      {children}
    </article>
  );
}

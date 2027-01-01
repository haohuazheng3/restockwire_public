import type { ReactNode } from "react";
import Image from "next/image";
import { Icon } from "@/components/gpu/Bits";
import { type Group, type Plan, fastChecksTag, goldRoot, label, photo, planName } from "@/lib/gold/catalog";

// The small pieces every gold page uses. The icons are the site's own set (components/gpu/Bits).
export { Icon, type IconName } from "@/components/gpu/Bits";
export function GroupImage({ group, priority = false }: { group: Group; priority?: boolean }) {
  return (
    <span className="ps-art">
      <Image
        src={photo(group)}
        width={600}
        height={600}
        alt={label(group) + ", drawn"}
        unoptimized
        loading={priority ? "eager" : "lazy"}
      />
    </span>
  );
}
export type Seed = { g?: Group; plan?: Plan };
export function setupURL(seed: Seed = {}) {
  const q = new URLSearchParams({ setup: "start" });
  if (seed.g) q.set("group", seed.g);
  if (seed.plan) q.set("plan", String(seed.plan));
  return goldRoot + "?" + q;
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
    <a data-gold-setup="" className={"btn btn-primary ps-cta" + (small ? " btn-sm" : "")} href={setupURL(seed)}>
      <Icon name="bell" size={16} />
      {children}
    </a>
  );
}
export const plans = [10] as const;
export const planIncludes = ["1 oz bars, small bars, large bars, coins", fastChecksTag, "A price limit per group", "Email & Phone Push"];
export function PlanCard({ tier, children }: { tier: Plan; children: ReactNode }) {
  return (
    <article className="ps-plan">
      <div className="ps-between">
        <h3>{planName(tier)}</h3>
        <Icon name="shipping" size={21} />
      </div>
      <p className="ps-amount">
        <strong>${tier}</strong> / month
      </p>
      <ul className="ps-includes">
        {planIncludes.map((t) => (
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

import { fastChecksTag, publicDelayMinutes } from "@/lib/pokemon/guides";

const shared = ["Instant phone alerts", "All retailers included"];
const planBenefits = [fastChecksTag, ...shared];
const setupBenefits = [
  `Alerts skip the ${publicDelayMinutes}+ min public delay`,
  ...shared,
];

export function PlanBenefits({ setup = false, localOnly = false, queuesOnly = false }: { setup?: boolean; localOnly?: boolean; queuesOnly?: boolean }) {
  const benefits = queuesOnly ? ["Queue signals", "Manual confirmation per item", "No guaranteed entry or purchase"]
    : localOnly ? ["Nearby Costco checks", "Confirmed in-store restocks", "All nearby warehouses included"]
    : setup ? setupBenefits : planBenefits;
  return (
    <ul aria-label="Included in every plan" className={setup ? "grid gap-2" : "flex flex-wrap gap-x-5 gap-y-2"}>
      {benefits.map((title) => (
        <li key={title} className={setup ? "flex items-start gap-2 text-balance" : "flex items-center gap-2"}>
          <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5 shrink-0 text-accent">
            <circle cx="10" cy="10" r="10" fill="currentColor" fillOpacity=".13" />
            <path d="m5.5 10 3 3 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <strong className="text-sm font-semibold text-ink">{title}</strong>
        </li>
      ))}
    </ul>
  );
}

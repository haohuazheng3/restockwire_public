/** Members can still review the five checkout steps and jump to their own stores. */
import { SPEED } from "@/lib/plans";
import { Stat, StatGrid, StepStrip } from "@/components/ui/Viz";
import { t } from "@/lib/i18n/server";
import { Section } from "@/components/alerts/Section";
import { BoltIcon } from "./icons";
import { DASHBOARD_GROUP } from "@/lib/dashboard";

export async function FastCheckoutCard() {
  const d = t().account.fast, u = t().account.units;
  return (
    <Section id="fast-checkout" group={DASHBOARD_GROUP} icon={<BoltIcon />} title={d.title} summary={d.sub} defaultOpen={false}>
      <StatGrid cols={2}>
        <Stat value={SPEED.alertSec} unit={u.s} label={d.push} />
        <Stat value="4" unit={u.taps} label={d.tapsLeft} tone="accent" />
      </StatGrid>
      <StepStrip className="mt-3" steps={d.steps} />
      <div className="mt-4 flex flex-wrap gap-2">
        <a href="#restock-times" className="btn btn-ghost btn-sm">{d.window}</a>
      </div>
    </Section>
  );
}

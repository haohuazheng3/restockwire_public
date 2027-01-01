import { StockIcon } from "@/components/stock/StockIcon";
import { publicDelayLabel, publicDelayNotice } from "@/lib/pokemon/guides";

export function PublicDelay() {
  return (
    <span
      data-pokemon-delay=""
      title={publicDelayNotice}
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--fill-1)] px-2 py-1 text-xs font-medium text-ink-2"
    >
      <StockIcon name="time" className="size-3.5" />
      {publicDelayLabel}
    </span>
  );
}

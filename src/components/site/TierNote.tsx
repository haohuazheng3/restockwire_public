import { tierLine } from "@/lib/tierLine";

/**
 * The small line under a section page's opening: the two speeds in one sentence.
 * `stacked` is for a parent that already spaces its children, so the note sits close to the line above it.
 */
export function TierNote({ seconds, stacked = false }: { seconds: number; stacked?: boolean }) {
  return (
    <p className={stacked ? "tier-note is-stacked" : "tier-note"} data-tier-note="">
      {tierLine(seconds)}
    </p>
  );
}

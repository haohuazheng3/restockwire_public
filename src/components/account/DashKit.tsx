/**
 * Pieces every member dashboard shares with the folded rows (components/alerts/Section): the sum line above the
 * rows and the state pills. The dashboards have no save bar and no save button (owner, 2027-01-01): a pick saves
 * itself, and the sum line is where the page says how that went. Plain markup with its own classes (globals.css),
 * so it looks the same inside the PS5 and graphics-card scope as on the Pokémon page.
 */
import type { ReactNode } from "react";
import type { SaveStatus } from "@/lib/autosave";

/** What is watched, in figures; one short note; how the last pick was saved; what still stops a save. */
export function SumBanner({
  figures,
  note,
  state,
  alert,
}: {
  figures: ReactNode;
  note?: ReactNode;
  state?: ReactNode;
  alert?: ReactNode;
}) {
  return (
    <div className="dash-sum" data-dash="sum">
      <div className="dash-sum-copy">
        <div className="dash-sum-figures">{figures}</div>
        {note != null && note !== "" && <div className="dash-sum-note">{note}</div>}
      </div>
      {state != null && (
        <div className="dash-sum-state" aria-live="polite">
          {state}
        </div>
      )}
      {alert}
    </div>
  );
}

export type Tone = "ok" | "warn" | "mute" | "accent";
export function Pill({ tone = "mute", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className="dash-pill" data-tone={tone}>
      {children}
    </span>
  );
}

export type Saving = {
  status: SaveStatus;
  /** What the failed save answered. */
  error?: string;
  /** The picks on the page differ from what is saved. */
  unsaved?: boolean;
  /** Why the picks on the page are not saved: something is still to pick or to correct. */
  problem?: string;
  onRetry?: () => void;
  /** Opens the row the problem is in. */
  onShow?: () => void;
};
const stuck = (s: Saving) => !!s.unsaved && !!s.problem;

/** The sum line's pill: saving, saved, or not saved. A member never reads "Saved" over picks that are not. */
export function SavePill(s: Saving) {
  if (stuck(s) || s.status === "failed") return <Pill tone="warn">Not saved</Pill>;
  if (s.status === "saving" || s.unsaved) return <Pill>Saving…</Pill>;
  return <Pill tone="ok">Saved</Pill>;
}

/** Under the figures, only when a pick is not saved: what is needed in a few words, or the retry. */
export function SaveAlert(s: Saving) {
  if (stuck(s))
    return (
      <div className="dash-sum-alert" role="alert">
        {s.onShow ? (
          <button type="button" onClick={s.onShow}>
            {s.problem}
          </button>
        ) : (
          s.problem
        )}
      </div>
    );
  if (s.status !== "failed") return null;
  return (
    <div className="dash-sum-alert" role="alert">
      {s.error || "Couldn’t save."}{" "}
      <button type="button" onClick={s.onRetry}>
        Retry
      </button>
    </div>
  );
}

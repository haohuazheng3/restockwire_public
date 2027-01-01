/**
 * Pieces every member dashboard shares with the folded rows (components/alerts/Section): the sum line above the
 * rows, the state pills, and the one save bar a changed draft brings up. Plain markup with its own classes
 * (globals.css), so it looks the same inside the PS5 and graphics-card scope as on the Pokémon page.
 */
import type { ReactNode } from "react";

/** What is watched, in figures; one short note; the state (saved, paused, unsaved). */
export function SumBanner({ figures, note, state }: { figures: ReactNode; note?: ReactNode; state?: ReactNode }) {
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

/** The state of the picks for the sum line. */
export function DraftState({ dirty, paused = false }: { dirty: boolean; paused?: boolean }) {
  return dirty ? (
    <Pill tone="accent">Unsaved changes</Pill>
  ) : paused ? (
    <Pill tone="warn">Paused</Pill>
  ) : (
    <Pill tone="ok">Saved</Pill>
  );
}

/**
 * The save bar: on screen only while the draft differs from what is saved, whichever row the change was made in.
 * `message` is what still stops a save, or what saving will do.
 */
export function SaveBar({
  show,
  label,
  busy = false,
  disabled = false,
  message,
  bad = false,
  onSave,
  onDiscard,
  discardLabel = "Discard",
}: {
  show: boolean;
  label: string;
  busy?: boolean;
  disabled?: boolean;
  message?: ReactNode;
  bad?: boolean;
  onSave: () => void;
  onDiscard: () => void;
  discardLabel?: string;
}) {
  if (!show) return null;
  return (
    <div className="dash-save" data-dash="save" role="region" aria-label="Unsaved changes">
      <div className="dash-save-inner">
        <div className={"dash-save-text" + (bad ? " dash-save-bad" : "")} role={bad ? "alert" : "status"}>
          {message ?? "Unsaved changes"}
        </div>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onDiscard}>
          {discardLabel}
        </button>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || disabled} onClick={onSave}>
          {label}
        </button>
      </div>
    </div>
  );
}

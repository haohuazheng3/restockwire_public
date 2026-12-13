"use client";
/**
 * The site's section block: a card whose header row (an optional icon, the title, a one-line summary, a chevron)
 * folds the body away. The dashboard and the alert panels are built from these — no dialogs, no extra pages.
 * Another part of the page can open one and scroll it into view with openSection("plan"); a link to #id does the same.
 *
 * Sections given the same `group` behave as one accordion (owner, 2026-12-12: every dashboard module a folded row):
 * opening one closes the others, so at most one body is on screen at a time.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

const OPEN_REQUEST = "pc:open-section";
const OPENED = "pc:section-opened";

export function openSection(id: string) {
  window.dispatchEvent(new CustomEvent(OPEN_REQUEST, { detail: id }));
}

export function Section({ id, title, summary, badge, foot, defaultOpen = true, inner = false, onOpen, group, icon, status, summaryFolded = false, children }: {
  id: string; title: ReactNode; summary?: ReactNode; badge?: ReactNode; defaultOpen?: boolean;
  /** A line under the header, outside the fold, shown open or folded (the plan's "Cancel subscription"). */
  foot?: ReactNode;
  /** Told the first time the section is open (lazy bodies). */
  onOpen?: () => void;
  /** Nested in another card (the alert panels): a lighter frame. */
  inner?: boolean;
  /** Sections sharing a group close each other: one open at a time. */
  group?: string;
  /** A small picture before the title (the dashboard rows). */
  icon?: ReactNode;
  /** A state pill (or two) at the start of the summary line, so on a phone the title keeps its own line. */
  status?: ReactNode;
  /** The summary repeats the body's first sentence: show it only while folded, so it is never read twice. */
  summaryFolded?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const root = useRef<HTMLElement>(null);
  // How it was opened: a tap on its header ("near": scroll only when the header has slipped out of view or the body
  // runs past the bottom of the screen once the others have closed) or a link / another part of the page ("start":
  // always bring its header to the top).
  const reveal = useRef<"near" | "start" | null>(null);
  useEffect(() => { if (open) onOpen?.(); }, [open, onOpen]);

  const show = useCallback((how: "near" | "start") => {
    reveal.current = how;
    setOpen(true);
    if (group) window.dispatchEvent(new CustomEvent(OPENED, { detail: { group, id } }));
  }, [group, id]);

  // Landing on /page#id, or following a link to #id on this page, opens the section ("Compare plans" → /account#plan).
  useEffect(() => {
    const fromHash = () => { if (window.location.hash === `#${id}`) show("start"); };
    const t = window.setTimeout(fromHash, 0);
    window.addEventListener("hashchange", fromHash);
    return () => { window.clearTimeout(t); window.removeEventListener("hashchange", fromHash); };
  }, [id, show]);
  useEffect(() => {
    const onRequest = (e: Event) => { if ((e as CustomEvent<string>).detail === id) show("start"); };
    const onOpened = (e: Event) => {
      const d = (e as CustomEvent<{ group: string; id: string }>).detail;
      if (group && d.group === group && d.id !== id) setOpen(false);
    };
    window.addEventListener(OPEN_REQUEST, onRequest);
    window.addEventListener(OPENED, onOpened);
    return () => { window.removeEventListener(OPEN_REQUEST, onRequest); window.removeEventListener(OPENED, onOpened); };
  }, [id, group, show]);
  // After it opens and the others have closed (one commit: React batches the state changes of the tap), check where
  // its header sits. Measured right here rather than in an animation-frame callback: a background tab gets no frames.
  useEffect(() => {
    const how = reveal.current;
    if (!open || !how) return;
    reveal.current = null;
    const el = root.current;
    if (!el) return;
    // Tucked under the sticky header, or running off the bottom of the screen: put its header at the top.
    const box = el.getBoundingClientRect();
    if (how === "start" || box.top < 96 || box.bottom > window.innerHeight) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [open]);

  const pad = inner ? "px-4" : "px-4 sm:px-5";
  return (
    <section id={id} ref={root} data-open={open} className={`${inner ? "pane-2" : "pane"} scroll-mt-28 overflow-hidden`}>
      <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => (open ? setOpen(false) : show("near"))}
        className={`flex w-full items-center gap-3 py-3.5 text-start transition hover:bg-ink/[0.025] ${pad}`}>
        {icon != null && <span aria-hidden className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl transition-colors ${open ? "bg-accent/12 text-accent" : "bg-ink/6 text-ink-2"}`}>{icon}</span>}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2"><span className={inner ? "font-semibold" : "text-[1.0625rem] font-semibold leading-6"}>{title}</span>{badge}</span>
          {(status != null || (summary != null && !(summaryFolded && open))) && (
            <span className="mt-0.5 flex min-w-0 items-center gap-2 text-sm text-ink-3">
              {status != null && <span className="shrink-0">{status}</span>}
              {summary != null && !(summaryFolded && open) && <span className="min-w-0 truncate">{summary}</span>}
            </span>
          )}
        </span>
        <svg viewBox="0 0 20 20" className={`h-5 w-5 shrink-0 text-ink-3 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 7.5 5 5 5-5" /></svg>
      </button>
      {foot != null && <div className={`-mt-2 pb-3 ${inner ? "px-4" : icon != null ? "pe-4 ps-16 sm:ps-[4.25rem]" : pad}`}>{foot}</div>}
      <div id={bodyId} hidden={!open} className={`border-t border-line pt-4 ${inner ? "px-4 pb-4" : `${pad} pb-5`}`}>{children}</div>
    </section>
  );
}

/** A count chip for a section title. */
export function Count({ n }: { n: number }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${n > 0 ? "bg-accent/12 text-accent" : "bg-ink/6 text-ink-3"}`}>{n}</span>;
}

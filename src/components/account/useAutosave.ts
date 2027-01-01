"use client";
import { useEffect, useRef, useState } from "react";
import { createSaver, type SaveState, type Saver } from "@/lib/autosave";

/** A tap goes out after this pause, so taps made in a row are one request. */
export const TAP_PAUSE = 250;
/** A typed price goes out after this pause, on blur or on Enter. */
export const TYPING_PAUSE = 700;
/** After the last save the page data is read again once, this long after things went quiet. */
const SETTLE = 2000;

type Input<T> = {
  /** The picks as they stand on the page, or null while there is nothing to edit. */
  value: T | null;
  /** What the server holds, as far as this page knows. */
  saved: T | null;
  keyOf: (value: T) => string;
  /** Why these picks cannot be saved as they stand. Nothing is sent while it is set. */
  problem: string;
  send: (value: T, saved: T, sure: boolean) => Promise<void>;
  onSaved: (value: T) => void;
  describe?: (e: unknown) => string;
  /** Called once things are quiet after a save, to read the rest of the page again. */
  settle?: () => void;
};

/** Saves the picks of a member dashboard as they are made. See lib/autosave for the order the saves go in. */
export function useAutosave<T>(input: Input<T>) {
  const [state, setState] = useState<SaveState>({ status: "saved", error: "" });
  const latest = useRef(input);
  const saver = useRef<Saver<T> | null>(null);
  const typed = useRef(0);
  const settling = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    latest.current = input;
  });
  const valueKey = input.value === null ? "" : input.keyOf(input.value);
  const savedKey = input.saved === null ? "" : input.keyOf(input.saved);
  const problem = input.problem;
  useEffect(() => {
    const { value, saved, keyOf } = latest.current;
    if (value === null || saved === null) return;
    let s = saver.current;
    if (!s) {
      s = saver.current = createSaver<T>({
        saved,
        key: keyOf,
        send: (v, was, sure) => latest.current.send(v, was, sure),
        describe: (e) => latest.current.describe?.(e) ?? "",
        onState: (to) => setState((was) => (was.status === to.status && was.error === to.error ? was : to)),
        onSaved(v) {
          latest.current.onSaved(v);
          if (settling.current) clearTimeout(settling.current);
          settling.current = setTimeout(() => {
            if (saver.current?.idle()) latest.current.settle?.();
          }, SETTLE);
        },
      });
    } else if (s.idle() && s.savedKey() !== savedKey) s.adopt(saved);
    if (problem) s.hold();
    else s.push(value, Date.now() - typed.current < 200 ? TYPING_PAUSE : TAP_PAUSE);
  }, [valueKey, savedKey, problem]);
  useEffect(() => {
    // A price typed just before the page is left still goes out.
    const leave = () => saver.current?.flush();
    const hidden = () => {
      if (document.visibilityState === "hidden") leave();
    };
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hidden);
      saver.current?.flush();
      saver.current?.end();
      saver.current = null;
      if (settling.current) clearTimeout(settling.current);
    };
  }, []);
  return {
    ...state,
    /** The picks on the page are not what the server holds. */
    unsaved: valueKey !== savedKey,
    retry: () => saver.current?.retry(),
    flush: () => saver.current?.flush(),
    /** Call on each keystroke in a price box: the next change waits for a pause in the typing. */
    typing: () => {
      typed.current = Date.now();
    },
  };
}

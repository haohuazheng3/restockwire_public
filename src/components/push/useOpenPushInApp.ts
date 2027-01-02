"use client";

import { useEffect } from "react";
import { openSection } from "@/components/alerts/Section";
import { track } from "@/lib/track";
import type { PushState } from "./usePush";

const KEY = "rw:push:row-opened";
/** How many visits open the row by themselves on one device. After that the member has seen it and chose not to. */
export const OPEN_TIMES = 3;

/**
 * Whether the Notifications row opens by itself: in the Home Screen app, push can be turned on here and is not, the
 * member did not turn it off on this device, and it has not already been opened OPEN_TIMES times.
 */
export function opensPushRow(push: Pick<PushState, "standalone" | "status" | "offHere">, opened: number): boolean {
  return push.standalone && push.status === "ready" && !push.offHere && opened < OPEN_TIMES;
}

/**
 * A member who has just added the app to the Home Screen opens it to turn push on. Since the dashboards became
 * folded rows (2027-01-01) the button sits inside the folded Notifications row: FlowGlance, 2027-01-02, one member
 * opened the new app, saw no button, left for the live board and never had push on; two others found it only after
 * opening other rows first. Before the rows, every member pressed it within the first minute.
 */
export function useOpenPushInApp(push: PushState, section: string) {
  const { standalone, status, offHere } = push;
  useEffect(() => {
    let opened = 0;
    try { opened = Number(localStorage.getItem(KEY)) || 0; } catch { /* private mode: opens on every visit */ }
    if (!opensPushRow({ standalone, status, offHere }, opened)) return;
    try { localStorage.setItem(KEY, String(opened + 1)); } catch { /* as above */ }
    // After every row has mounted its listener.
    const t = window.setTimeout(() => { openSection(section); track("push_row_opened", { section }); }, 0);
    return () => window.clearTimeout(t);
  }, [standalone, status, offHere, section]);
}

import { useLayoutEffect, useRef } from "react";

// Safari can shrink only the visual viewport when opening the keyboard. The
// focused input is then visible, but its submit button can sit under the keys.
export function useEmailViewport(code: boolean, failed: boolean, message: string | null) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = host.current;
    if (!root) return;
    const dialog = root.closest("dialog");
    const scroller = root.closest<HTMLElement>(".pokemon-stage") ?? dialog;
    const viewport = window.visualViewport;
    let frame = 0;
    function reveal() {
      if (!root || (viewport && viewport.scale !== 1)) return;
      const input = root.querySelector("input");
      const action = root.querySelector<HTMLElement>(failed ? '[role="alert"] button' : 'button[type="submit"]');
      if (!input || !action) return;
      const height = viewport?.height ?? window.innerHeight;
      const top = viewport?.offsetTop ?? 0;
      const keyboard = window.innerHeight - height > 110;
      const focused = root.contains(document.activeElement);
      // A sheet with no scroll area of its own (the members' alert lightbox): with the keyboard up, placing the field
      // is Safari's job. This used to lift and shrink the sheet as well, and the two corrections pushed the field
      // out of the part of the page still on screen (owner, 2026-12-29: typing worked, the text could not be seen).
      if (dialog && scroller === dialog && keyboard) return;
      if (!focused && !message && !(scroller && (height < 600 || failed))) return;
      const box = scroller?.getBoundingClientRect();
      const lo = Math.max(box?.top ?? top, top) + 6;
      const hi = Math.min(box?.bottom ?? top + height, top + height) - 8;
      const a = action.getBoundingClientRect();
      const b = input.getBoundingClientRect();
      const hint = root.querySelector("[data-entry-error]")?.getBoundingClientRect();
      const start = Math.min(a.top, b.top, hint?.top ?? Infinity);
      const end = Math.max(a.bottom, b.bottom, hint?.bottom ?? 0);
      if (hi <= lo || !a.height) return;
      const delta = end - start > hi - lo ? (hint ? hint.bottom - hi : (focused ? b.top : a.top) - lo) :
        end > hi ? end - hi : start < lo ? start - lo : 0;
      if (Math.abs(delta) < 1) return;
      if (scroller) scroller.scrollTop += delta;
      else if (focused || message) window.scrollBy(0, delta);
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(reveal);
    }
    schedule();
    const settled = window.setTimeout(schedule, 340);
    root.addEventListener("focusin", schedule);
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    return () => {
      window.clearTimeout(settled);
      cancelAnimationFrame(frame);
      root.removeEventListener("focusin", schedule);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [code, failed, message]);
  return host;
}

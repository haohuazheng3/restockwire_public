"use client";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { Icon } from "./Bits";
// The editor sheet of My graphics card alerts: the PS5 one, with its classes (`ps5 ps-sheet` in ps5.css), so the
// page that shows it loads that stylesheet. The alert setup has its own sheet (Setup.tsx).
export function Sheet({
  close,
  title,
  eyebrow,
  back,
  children,
  footer,
  section,
  compact = false,
}: {
  close: () => void;
  title: string;
  eyebrow: string;
  section: string;
  compact?: boolean;
  back?: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    main = useRef<HTMLDivElement>(null),
    touch = useRef(0);
  useLayoutEffect(() => {
    const el = ref.current!,
      root = document.documentElement;
    root.classList.add("dialog-open");
    el.showModal();
    const v = window.visualViewport;
    function resize() {
      if (!v || v.scale !== 1) return;
      el.style.setProperty("--ps-height", v.height + "px");
      el.style.setProperty("--ps-bottom", Math.max(0, window.innerHeight - v.height - v.offsetTop) + "px");
      if (el.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement)
        document.activeElement.scrollIntoView({ block: "nearest" });
    }
    resize();
    v?.addEventListener("resize", resize);
    v?.addEventListener("scroll", resize);
    return () => {
      el.close();
      root.classList.remove("dialog-open");
      v?.removeEventListener("resize", resize);
      v?.removeEventListener("scroll", resize);
    };
  }, []);
  useLayoutEffect(() => {
    main.current?.scrollTo(0, 0);
    ref.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
  }, [section]);
  return (
    <dialog
      className={"alert-dialog ps5 ps-sheet" + (compact ? " ps-compact" : "")}
      ref={ref}
      aria-labelledby="ps-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target !== ref.current) return;
        const rect = ref.current!.getBoundingClientRect();
        if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) close();
      }}
    >
      <div
        className="ps-grip"
        onTouchStart={(e) => {
          touch.current = e.touches[0].clientY;
        }}
        onTouchEnd={(e) => {
          if (e.changedTouches[0].clientY - touch.current > 60) close();
        }}
      >
        <span />
      </div>
      <div className="ps-heading">
        {back && (
          <button className="ps-icon-btn" type="button" aria-label="Back" onClick={back}>
            <Icon name="back" />
          </button>
        )}
        <div>
          <p>{eyebrow}</p>
          <h2 tabIndex={-1} id="ps-dialog-title">
            {title}
          </h2>
        </div>
        <button className="ps-icon-btn" aria-label="Close" type="button" onClick={close}>
          <Icon name="cross" />
        </button>
      </div>
      <div className="ps-scroll" ref={main}>
        {children}
      </div>
      {footer && <div className="ps-actions">{footer}</div>}
    </dialog>
  );
}

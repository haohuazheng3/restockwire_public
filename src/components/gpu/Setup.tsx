"use client";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/nextjs";
import { EmailSignIn } from "@/components/alerts/EmailSignIn";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import "@/components/pokemon/SetupViewport.css";
import { track } from "@/lib/track";
import { clearPendingSignIn, readPendingSignIn } from "@/lib/signInResume";
import {
  type Plan,
  cards,
  fastChecksTag,
  gpuAccount,
  label,
  models,
  money,
  planName,
  prices,
  sellers,
} from "@/lib/gpu/catalog";
import { matchesPlan, normalizeRules } from "@/lib/gpu/rules";
import { setupRules } from "@/lib/gpu/limits";
import { post, describeError, draftKey, setupResume, forget } from "@/lib/gpu/client";
import { trackOptions } from "./Choices";
import { CardThumb, PriceLimit, invalidPrice, type PriceEdits } from "./Price";
import { type Step, pack, start } from "./draft";

// The graphics card setup is the PS5 setup with cards in it: the same sheet, step bar, rows, price limit, plan row
// and buttons. Three steps: cards, the price limit, the plan. Alert types and retailers are not asked: every
// retailer, shipping and queues. It is drawn through a portal on <body>, outside the `.ps5` scope of the pages.
const stepNames = ["Products", "Options", "Plan"];
const benefits = [fastChecksTag, "Instant phone alerts", "All retailers included", "Shipping & queue alerts"];
const count = (n: number) => n + (n === 1 ? " card" : " cards");

function kept() {
  try {
    return sessionStorage.getItem(draftKey);
  } catch {
    return null;
  }
}
function Tick() {
  return (
    <svg
      className="size-3.5"
      viewBox="0 0 16 16"
      stroke="currentColor"
      fill="none"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m3 8 3 3 7-7" />
    </svg>
  );
}
export default function Setup({ query, close }: { query: string; close: () => void }) {
  const { isSignedIn, isLoaded } = useAuth();
  const [init] = useState(() => start(query, kept()));
  const [r, set] = useState(init.r);
  const [step, move] = useState<Step>(init.step);
  const [edits, setEdits] = useState<PriceEdits>({});
  const [error, fail] = useState("");
  const [pending, pay] = useState<Plan>();
  const [verified, passed] = useState(false);
  const [existing, member] = useState(false);
  // The plan check of this visit to the third step has answered.
  const [answered, answer] = useState(false);
  const [retry, bump] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const drag = useRef<number | null>(null);
  const first = useRef(false);
  const auth = !!isSignedIn || verified;
  const chosen = models.filter((m) => r.models.includes(m));
  const priceInvalid = invalidPrice(chosen, edits);
  const reach = !chosen.length ? 1 : step === 1 || priceInvalid ? 2 : 3;
  // The third step of a visitor is the picks to confirm with the email field under them. The plan opens after the
  // code.
  const emailStage = step === 3 && !auth;
  // Until it has, the plan row is not drawn: it never shows for a moment before the check and is counted once.
  const waiting = step === 3 && auth && (!answered || !isLoaded);
  const plansShown = step === 3 && !emailStage && !waiting && !existing;
  const save = useCallback(() => {
    try {
      sessionStorage.setItem(draftKey, pack({ r, step, focus: init.focus }));
    } catch {}
  }, [r, step, init.focus]);
  useEffect(() => {
    save();
  }, [save]);
  useEffect(() => {
    if (first.current) return;
    first.current = true;
    track("gpu_setup_open", {
      focused: init.focus || "none",
      step: init.step,
      shop: init.shop || "none",
      method: init.method || "none",
    });
  }, [init]);
  useLayoutEffect(() => {
    const el = dialog.current!;
    const root = document.documentElement;
    root.classList.add("pokemon-setup-open");
    el.showModal();
    el.querySelector<HTMLElement>(".pokemon-dialog-head h2")?.focus({ preventScroll: true });
    // The sheet's own fit to the part of the screen that is visible, as the PS5 and Pokémon sheets have it.
    const viewport = window.visualViewport;
    function resize() {
      if (!viewport || viewport.scale !== 1) return;
      // Phone keyboards can shrink the visual viewport without changing dvh.
      const keyboard = window.innerHeight - viewport.height > 110;
      el.toggleAttribute("data-keyboard", keyboard);
      el.style.setProperty("--setup-height", viewport.height + "px");
      el.style.setProperty(
        "--setup-bottom",
        Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + "px",
      );
      if (keyboard && document.activeElement instanceof HTMLInputElement && el.contains(document.activeElement))
        document.activeElement.scrollIntoView({ block: "nearest" });
    }
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    return () => {
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      el.close();
      root.classList.remove("pokemon-setup-open");
    };
  }, []);
  function focusStep() {
    requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
  }
  function go(n: Step) {
    move(n);
    fail("");
    if (n !== 3) answer(false);
    focusStep();
  }
  // What this setup sends: every retailer and alert type, the cards in catalog order.
  const picked = () => normalizeRules(setupRules(r));
  function jump(to: number) {
    if (pending || to === step || to > reach || to < 1) return;
    if (step === 3 && !auth && readPendingSignIn()?.href === setupResume) clearPendingSignIn();
    if (step === 1) track("gpu_products_selected", { models: chosen.join(",") });
    if (to === 3) trackOptions(picked());
    go(to as Step);
  }
  async function checkout(p: Plan) {
    if (pending) return;
    const rules = picked();
    // The selection is checked against the catalogue only. No step waits for a stock reading.
    if (!matchesPlan(rules, p)) {
      fail("Check the selected cards and price limits.");
      return;
    }
    save();
    fail("");
    pay(p);
    try {
      track("gpu_checkout_start", { usd: p, models: chosen.length });
      const result = await post({ action: "checkout", usd: p, rules });
      if (!result.url) throw new Error("Try again in a moment.");
      location.assign(result.url);
    } catch (e) {
      fail(describeError(e));
      pay(undefined);
    }
  }
  function pick(p: Plan) {
    if (pending) return;
    track("gpu_plan_selected", { usd: p, models: chosen.length, signed: auth });
    void checkout(p);
  }
  // A member edits the plan they have. Everyone else sees the plan: payment opens only from the plan row tapped there.
  const known = useEffectEvent((isMember: boolean) => {
    member(isMember);
    fail("");
    answer(true);
  });
  const unknown = useEffectEvent((e: unknown) => {
    fail(describeError(e));
    answer(true);
  });
  useEffect(() => {
    if (!auth || step !== 3) return;
    const c = new AbortController();
    let active = true;
    const verify = async () => {
      try {
        const res = await post({ action: "status" }, "", AbortSignal.any([c.signal, AbortSignal.timeout(12500)]));
        if (active) known(!!res.member);
      } catch (e) {
        if (active) unknown(e);
      }
    };
    void verify();
    return () => {
      active = false;
      c.abort();
    };
  }, [auth, step, retry]);
  const seen = useRef(false);
  useEffect(() => {
    if (plansShown && !seen.current) track("gpu_plan_view", { models: r.models.length, member: false, signed: auth });
    seen.current = plansShown;
  }, [plansShown, r.models.length, auth]);
  function leave() {
    if (pending) return;
    if (readPendingSignIn()?.href === setupResume) clearPendingSignIn();
    forget();
    close();
  }
  function finishDrag(e: PointerEvent) {
    const from = drag.current;
    drag.current = null;
    if (dialog.current) dialog.current.style.translate = "";
    if (from !== null && e.type === "pointerup" && e.clientY - from > 84) leave();
  }
  const heading = existing ? "My graphics card alerts" : "Graphics card alerts";
  // The third step's card: the cards, drawn and counted. The row is the way back to the first step; nothing on the
  // card says so. Before the code it also names the plan with its price.
  const faces = chosen.slice(0, 2);
  const cardRow =
    "flex w-full min-w-0 items-center gap-3 px-3.5 py-3 text-start transition enabled:hover:bg-ink/[0.035]";
  const picksCard = (withPlan: boolean) => (
    <div
      role="group"
      aria-label="Your alerts"
      className="pokemon-confirm overflow-hidden rounded-2xl border border-line-2 bg-[var(--pane-solid)]"
    >
      <button
        type="button"
        disabled={!!pending}
        onClick={() => jump(1)}
        className={cardRow}
        aria-label={"Edit cards · " + count(chosen.length)}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          {faces.map((m, i) => (
            <span key={m} className="flex min-w-0 items-center gap-3">
              <CardThumb model={m} small />
              <span className="min-w-0 flex-1">
                {i === 0 && <span className="block truncate text-xs font-medium text-ink-3">Cards</span>}
                <span className="line-clamp-2 text-sm leading-snug font-medium">
                  {label(m)}
                  {i === faces.length - 1 && chosen.length > faces.length ? " +" + (chosen.length - faces.length) : ""}
                </span>
              </span>
            </span>
          ))}
        </span>
        <span className="display shrink-0 ps-1 text-2xl tabular-nums" aria-hidden>
          {chosen.length}
        </span>
      </button>
      {withPlan && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-line-2 bg-accent/[0.06] px-3.5 py-3">
          <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-semibold text-accent">
            {planName(prices[0])} · ${prices[0]}/mo
          </span>
          <span className="rounded-full bg-warn/12 px-2.5 py-0.5 text-xs font-semibold text-warn">{benefits[0]}</span>
          <span className="rounded-full bg-ok/10 px-2.5 py-0.5 text-xs font-semibold text-ok">Instant push alerts</span>
        </p>
      )}
    </div>
  );
  if (typeof document === "undefined") return null;
  return createPortal(
    <dialog
      ref={dialog}
      lang="en"
      dir="ltr"
      className="alert-dialog pokemon-setup-dialog"
      aria-label={heading}
      onCancel={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          leave();
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) leave();
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div
          className="pokemon-grip flex h-5 shrink-0 touch-none items-center justify-center sm:hidden"
          aria-hidden="true"
          onPointerDown={(e) => {
            if (!e.isPrimary) return;
            drag.current = e.clientY;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (drag.current !== null && dialog.current && e.isPrimary)
              dialog.current.style.translate = "0 " + Math.max(0, e.clientY - drag.current) + "px";
          }}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
        >
          <span className="h-1 w-9 rounded-full bg-ink/20" />
        </div>
        <div className="pokemon-dialog-head flex shrink-0 items-center justify-between gap-1 px-4 pb-2 sm:px-7 sm:pt-5 sm:pb-3">
          <h2 tabIndex={-1} className="display text-[1.35rem] outline-none min-[360px]:text-2xl sm:text-3xl">
            {heading}
          </h2>
          <button
            type="button"
            onClick={leave}
            aria-label="Close"
            className="-me-2 grid size-11 shrink-0 place-items-center rounded-full text-ink-2 transition hover:bg-ink/8 hover:text-ink"
          >
            <svg
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <section aria-label="Set up graphics card alerts" className="relative flex min-h-0 flex-1 flex-col">
          <ol
            aria-label={"Step " + step + " of 3"}
            data-setup-stage={emailStage ? "email" : step}
            className="pokemon-steps grid shrink-0 grid-cols-3 gap-2 px-4 pb-2 sm:px-7 sm:pb-3"
          >
            {stepNames.map((name, i) => (
              <li key={name}>
                <button
                  type="button"
                  aria-current={step === i + 1 ? "step" : undefined}
                  disabled={!!pending || i + 1 > reach}
                  onClick={() => jump(i + 1)}
                  className="group min-h-11 w-full text-start disabled:cursor-default"
                >
                  <span className="block h-1.5 overflow-hidden rounded-full bg-ink/8">
                    <span
                      className={
                        "block h-full rounded-full bg-accent transition-[width] duration-300 motion-reduce:transition-none " +
                        (i < step ? "w-full" : "w-0")
                      }
                    />
                  </span>
                  <span
                    className={
                      "mt-2 flex items-center gap-1.5 text-xs font-medium " +
                      (i + 1 === step ? "text-ink" : i + 1 <= reach ? "text-ink-2 group-hover:text-ink" : "text-ink-3")
                    }
                  >
                    <span
                      aria-hidden="true"
                      className={
                        "grid size-5 shrink-0 place-items-center rounded-full text-[11px] " +
                        (i + 1 === step
                          ? "bg-accent text-[var(--accent-ink)]"
                          : i + 1 < step
                            ? "bg-accent/10 text-accent"
                            : "bg-ink/5")
                      }
                    >
                      {i + 1 < step ? <Tick /> : i + 1}
                    </span>
                    {name}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <div
            key={step}
            className={
              "step-in space-y-3 pokemon-stage min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-5 sm:px-7 " +
              (step === 1
                ? "setup-fit"
                : step === 2
                  ? "pokemon-prices"
                  : emailStage
                    ? "pokemon-signin"
                    : "pokemon-summary")
            }
          >
            <h2
              className={step !== 3 ? "sr-only" : "display text-xl font-semibold outline-none sm:text-2xl"}
              ref={title}
              tabIndex={-1}
            >
              {
                [
                  "Choose your cards",
                  "Set your price limit",
                  emailStage ? "Confirm your alerts" : "Choose a monthly plan",
                ][step - 1]
              }
            </h2>
            {emailStage && <p className="pokemon-sub !mt-0.5 text-sm text-ink-3">We’ll email you a 6-digit code.</p>}
            {step === 1 && (
              <>
                <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-2">
                  <span role="status">
                    {models.length} cards · {sellers.length} US retailers
                  </span>
                  <button
                    type="button"
                    className="!font-medium !text-accent"
                    onClick={() => set({ ...r, models: chosen.length === models.length ? [] : [...models] })}
                  >
                    {chosen.length === models.length ? "Clear all" : "Select all"}
                  </button>
                </div>
                <div className="grid gap-1.5">
                  {(init.focus ? [init.focus, ...models.filter((m) => m !== init.focus)] : models).map((m) => {
                    const on = r.models.includes(m);
                    return (
                      <label
                        key={m}
                        className={
                          "relative flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 focus-within:ring-2 focus-within:ring-accent " +
                          (on ? "border-accent bg-pane" : "border-line hover:border-line-2 hover:bg-ink/[.03]")
                        }
                      >
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() =>
                            set({ ...r, models: on ? r.models.filter((k) => k !== m) : [...r.models, m] })
                          }
                          className="absolute start-3 size-5 cursor-pointer opacity-0"
                          aria-label={label(m)}
                        />
                        <span
                          className={
                            "pointer-events-none grid size-5 shrink-0 place-items-center rounded-md border " +
                            (on ? "border-accent bg-accent text-white" : "border-line-2 bg-pane")
                          }
                        >
                          {on && <Tick />}
                        </span>
                        <CardThumb model={m} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium">{label(m)}</span>
                          <span className="block text-xs leading-5 text-ink-2">{cards[m].memory}</span>
                        </span>
                        <span className="text-end text-sm font-medium tabular-nums">
                          {money(cards[m].msrp)}
                          <span className="block text-xs font-normal text-ink-2">MSRP</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </>
            )}
            {step === 2 && (
              <>
                <h3 className="font-semibold">Price limit</h3>
                <PriceLimit r={r} set={set} edits={edits} onEdits={setEdits} />
              </>
            )}
            {step === 3 &&
              (emailStage ? (
                <div className="mx-auto w-full max-w-md space-y-3">
                  {picksCard(true)}
                  <div className="pokemon-email">
                    <EmailSignIn
                      compact
                      gpu
                      cta="Send code"
                      onAttempt={save}
                      carry={() => ({ href: setupResume })}
                      onSignedIn={() => passed(true)}
                    />
                  </div>
                </div>
              ) : waiting ? (
                <div role="status" className="flex min-h-44 items-center justify-center gap-2 text-sm text-ink-2">
                  <span className="spinner" aria-hidden /> Checking your plan…
                </div>
              ) : existing ? (
                <div className="space-y-3 text-sm">
                  <p>You already have a graphics card plan. Edit your alerts in one place.</p>
                  <a className="btn btn-primary" href={gpuAccount}>
                    My graphics card alerts
                  </a>
                </div>
              ) : (
                <>
                  {/* Under the title only the number of cards. */}
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5" data-plan-count="">
                    <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-semibold text-accent">
                      {count(chosen.length)}
                    </span>
                  </p>
                  <div role="group" aria-label="Monthly graphics card plans" className="grid min-w-0 gap-2.5">
                    {prices.map((p) => {
                      const opening = pending === p;
                      return (
                        <button
                          key={p}
                          type="button"
                          aria-label={"Checkout · $" + p + "/mo · " + planName(p)}
                          disabled={!!pending}
                          aria-busy={opening}
                          onClick={() => pick(p)}
                          className="flex w-full items-center gap-3 rounded-2xl border border-accent bg-accent/[.065] px-4 py-3.5 text-start transition enabled:hover:border-accent enabled:active:scale-[0.99] disabled:cursor-wait"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block text-base font-semibold">{planName(p)}</span>
                            <span className="mt-0.5 block text-sm text-ink-3">
                              {opening ? "Opening…" : sellers.length + " US retailers"}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-baseline gap-0.5">
                            <strong className="display text-2xl tabular-nums">${p}</strong>
                            <span className="text-xs text-ink-3">/mo</span>
                          </span>
                          <span
                            aria-hidden
                            className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-[var(--accent-ink)]"
                          >
                            {opening ? (
                              <span className="spinner" />
                            ) : (
                              <svg
                                viewBox="0 0 16 16"
                                className="size-3.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M6 3.5 10.5 8 6 12.5" />
                              </svg>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="rounded-xl bg-[var(--fill-1)] px-3 py-2.5 text-sm">
                    <ul aria-label="Included in the plan" className="grid gap-2">
                      {benefits.map((line) => (
                        <li key={line} className="flex items-start gap-2 text-balance">
                          <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5 shrink-0 text-accent">
                            <circle cx="10" cy="10" r="10" fill="currentColor" fillOpacity=".13" />
                            <path
                              d="m5.5 10 3 3 6-6"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                          <strong className="text-sm font-semibold text-ink">{line}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <p className="text-xs leading-5 text-ink-2">
                    Confirm on Stripe. Renews monthly in USD. Cancel anytime.{" "}
                    <Link href="/refunds" target="_blank" className="text-accent">
                      Refund policy ↗
                    </Link>
                  </p>
                  {picksCard(false)}
                </>
              ))}
          </div>
          <div className="pokemon-actions shrink-0 space-y-2 border-t border-line bg-pane-solid px-4 py-3 sm:px-7 sm:py-4">
            {priceInvalid && step === 2 && (
              <p role="status" className="text-sm text-bad">
                Correct or clear the highlighted prices.{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => dialog.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus()}
                >
                  Show price
                </button>
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-bad">
                {error}{" "}
                {step === 3 && auth && (
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      fail("");
                      answer(false);
                      bump((n) => n + 1);
                    }}
                  >
                    Retry
                  </button>
                )}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {step > 1 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm sm:!px-5"
                  onClick={() => jump(step - 1)}
                  disabled={!!pending}
                >
                  Back
                </button>
              )}
              {step !== 3 && (
                <span className="me-auto text-sm text-ink-2" aria-live="polite">
                  {chosen.length}
                  <span className="max-[359px]:hidden"> selected</span>
                  <span className="min-[360px]:hidden">/{models.length}</span>
                  {chosen.length > 0 && <span className="block text-xs">${prices[0]}/mo</span>}
                </span>
              )}
              {step !== 3 && (
                <button
                  type="button"
                  className="btn btn-primary min-w-28 max-[359px]:min-w-20 max-sm:!px-3"
                  disabled={step >= reach}
                  onClick={() => jump(step + 1)}
                >
                  Next →
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </dialog>,
    document.body,
  );
}

"use client";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/nextjs";
import { EmailSignIn } from "@/components/alerts/EmailSignIn";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import "@/components/pokemon/SetupViewport.css";
import { nearestZip } from "@/lib/pokemon/zipLocate";
import { track } from "@/lib/track";
import { clearPendingSignIn, readPendingSignIn } from "@/lib/signInResume";
import {
  type Model,
  type Plan,
  consoles,
  fastChecksTag,
  label,
  models,
  money,
  psAccount,
  sellers,
} from "@/lib/ps5/catalog";
import { type Nearby, type Rules, defaults, maxPlaces, standardOnly, validRules } from "@/lib/ps5/rules";
import { selectionError } from "@/lib/ps5/selection";
import { setupRules } from "@/lib/ps5/limits";
import { post, describeError, draftKey, setupResume, forget } from "@/lib/ps5/client";
import { trackOptions } from "./Choices";
import { ConsoleThumb, PriceLimit, invalidPrice, type PriceEdits } from "./Price";

// The PS5 setup is the Pokémon setup with consoles in it: the same sheet, step bar, rows, price limit,
// plan cards and buttons (the owner, 2026-12-28). Three steps: consoles, the price limit, the plan.
// Alert types and retailers are not asked: every online retailer, shipping and queues, plus any store ticked.
type Step = 1 | 2 | 3;
type Draft = { r: Rules; step: Step; focus?: Model; local: boolean };
const stepNames = ["Products", "Options", "Plan"];
const plans = [5, 8] as const;
const benefits = [
  fastChecksTag,
  "Instant phone alerts",
  "All retailers included",
  "Plus adds pickup & in-store alerts at up to 3 stores",
];
const firstStores = 6;

function start(query: string, storeZip: string): Draft {
  const q = new URLSearchParams(query);
  if (q.get("setup") === "resume") {
    try {
      const saved = JSON.parse(sessionStorage.getItem(draftKey) || "null");
      if (saved?.at > Date.now() - 4 * 3600_000 && validRules(saved.r) && [1, 2, 3].includes(saved.step))
        return {
          r: saved.r,
          step: saved.step,
          focus: models.includes(saved.focus) ? saved.focus : undefined,
          local: !!saved.local || saved.r.stores.length > 0,
        };
    } catch {}
  }
  const focus = models.find((m) => m === q.get("model"));
  const r = defaults(focus ? [focus] : []);
  const store = q.get("store") || "";
  const method = q.get("method");
  if (!storeZip && /^\d{5}$/.test(q.get("area") || "")) storeZip = q.get("area")!;
  const chosen = /^(?:target|costco)-[1-9]\d{0,5}$/.test(store) && !!storeZip;
  // A link from a store, a local alert type or the Plus plan asks for the store box. Nothing else shows it.
  const local =
    chosen || method === "pickup" || method === "in-store" || q.get("shop") === "costco" || q.get("plan") === "8";
  if (chosen) r.stores = [store];
  if (storeZip && local) r.zip = storeZip;
  return { r, step: 1, focus, local };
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
// What was picked, shown once on the options step.
function Picks({ chosen, edit }: { chosen: Model[]; edit: () => void }) {
  const [expanded, show] = useState(false);
  const [first, ...others] = chosen;
  if (!first) return null;
  return (
    <div className="pokemon-picks rounded-2xl bg-[var(--fill-1)] px-3 py-2 text-start">
      <div className="flex items-center gap-2.5">
        <ConsoleThumb model={first} small />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] leading-4 font-semibold">{label(first)}</p>
          {!!others.length && (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => show(!expanded)}
              className="pokemon-pick-details min-h-8 !text-xs !font-medium !text-accent"
            >
              {expanded ? (
                "Show less"
              ) : (
                <>
                  <span>{"+" + others.length + " more · "}</span>
                  {"View all " + chosen.length}
                </>
              )}
            </button>
          )}
        </div>
        <button
          type="button"
          className="min-h-10 min-w-9 shrink-0 !text-xs !font-semibold !text-accent"
          onClick={edit}
          aria-label="Edit products"
        >
          Edit
        </button>
      </div>
      {expanded && (
        <ul className="divide-y divide-line">
          {others.map((m) => (
            <li key={m} className="flex items-center gap-2.5 py-2 text-xs">
              <ConsoleThumb model={m} small />
              <span>{label(m)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
type Locating = "idle" | "asking" | "blocked" | "unavailable" | "outside";
const locatingNotes: Partial<Record<Locating, string>> = {
  asking: "Finding your location…",
  blocked: "Location is blocked for this site. Enter a ZIP instead.",
  unavailable: "Can’t read your location. Enter a ZIP instead.",
  outside: "No US ZIP area near your location. Enter a ZIP instead.",
};
const pin = (
  <>
    <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
    <circle cx="12" cy="10" r="2.75" />
  </>
);
// The Plus plan's stores: a ZIP, then up to three stores to tick. An empty box asks for online alerts only.
function Stores({
  r,
  set,
  near,
  setNear,
}: {
  r: Rules;
  set: (r: Rules) => void;
  near: Nearby[] | null;
  setNear: (n: Nearby[] | null) => void;
}) {
  const tip = useId();
  const [error, fail] = useState("");
  const [busy, loading] = useState(false);
  const [attempt, retry] = useState(0);
  const [all, showAll] = useState(false);
  const [locating, locate] = useState<Locating>("idle");
  const { zip, miles } = r;
  useEffect(() => {
    if (!/^\d{5}$/.test(zip)) return;
    const controller = new AbortController();
    const id = setTimeout(async () => {
      loading(true);
      fail("");
      try {
        const response = await post(
          { zip, miles },
          "/nearby",
          AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        );
        if (!controller.signal.aborted) setNear(response.stores || []);
      } catch (e) {
        if (!controller.signal.aborted) fail(describeError(e));
      } finally {
        if (!controller.signal.aborted) loading(false);
      }
    }, 220);
    return () => {
      clearTimeout(id);
      controller.abort();
    };
  }, [zip, miles, setNear, attempt]);
  function enter(value: string) {
    const next = value.replace(/\D/g, "").slice(0, 5);
    if (next === zip) return;
    setNear(null);
    fail("");
    loading(false);
    showAll(false);
    set({ ...r, stores: [], zip: next });
  }
  function nearMe() {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) return locate("unavailable");
    locate("asking");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        nearestZip(position.coords.latitude, position.coords.longitude).then(
          (found) => {
            if (found) enter(found);
            locate(found ? "idle" : "outside");
          },
          () => locate("unavailable"),
        );
      },
      (problem) => locate(problem.code === problem.PERMISSION_DENIED ? "blocked" : "unavailable"),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  }
  const stores = (near ?? []).filter((s) => s.models.some((m) => r.models.includes(m)));
  const lastTicked = stores.reduce((last, s, i) => (r.stores.includes(s.key) ? i : last), -1);
  const visible = all ? stores : stores.slice(0, Math.max(firstStores, lastTicked + 1));
  const hidden = stores.length - visible.length;
  const full = r.stores.length >= maxPlaces;
  const note = locatingNotes[locating];
  return (
    <fieldset className="min-w-0 space-y-2" data-name="in-store">
      <legend className="sr-only">Optional nearby store alerts</legend>
      <h3 aria-hidden="true" className="text-[15px] font-semibold tracking-tight">
        Nearby stores<span className="font-normal text-ink-2"> · Plus $8/mo</span>
      </h3>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <label className="search-field flex h-11 min-w-0 items-center gap-1.5 rounded-xl border border-line bg-pane px-2.5 forced-colors:focus-within:outline-2">
          <svg
            viewBox="0 0 24 24"
            className="size-4 shrink-0 text-ink-2"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.8"
            aria-hidden
          >
            {pin}
          </svg>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="ZIP code (optional)"
            aria-label="ZIP code"
            maxLength={5}
            value={zip}
            aria-describedby={tip}
            aria-invalid={!!error}
            data-private="true"
            className="search-input h-full min-w-0 flex-1 appearance-none bg-transparent text-base tabular-nums"
            onChange={(e) => {
              locate("idle");
              enter(e.target.value);
            }}
          />
        </label>
        <button
          type="button"
          onClick={nearMe}
          disabled={locating === "asking"}
          aria-busy={locating === "asking"}
          className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-pane px-3 !text-sm !font-semibold whitespace-nowrap !text-accent hover:bg-accent/10 disabled:opacity-60"
        >
          {locating === "asking" ? (
            <span className="spinner" aria-hidden />
          ) : (
            <svg
              viewBox="0 0 24 24"
              className="size-4 shrink-0"
              stroke="currentColor"
              fill="none"
              strokeWidth="1.8"
              aria-hidden
            >
              {pin}
            </svg>
          )}
          Near me
        </button>
      </div>
      <div id={tip} data-private="true" aria-live="polite" className="text-xs leading-5 text-ink-2 empty:hidden">
        {note ? (
          <span className={locating === "asking" ? "" : "text-bad"}>{note}</span>
        ) : busy ? (
          "Finding stores…"
        ) : zip.length === 5 && error ? (
          <span className="flex items-center justify-between gap-1">
            <span className="text-bad">{error}</span>
            <button
              type="button"
              onClick={() => retry((n) => n + 1)}
              className="shrink-0 py-1 !font-medium !text-accent"
            >
              Retry
            </button>
          </span>
        ) : stores.length ? (
          r.stores.length + " of " + maxPlaces + " ticked"
        ) : near && zip.length === 5 ? (
          "No stores for these consoles within " + miles + " miles."
        ) : null}
      </div>
      {!!stores.length && (
        <div
          role="group"
          aria-label="Stores to watch"
          data-private="true"
          className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-pane"
        >
          {visible.map((s) => {
            const on = r.stores.includes(s.key);
            const blocked = !on && full;
            return (
              <button
                key={s.key}
                type="button"
                role="checkbox"
                aria-checked={on}
                aria-disabled={blocked || undefined}
                onClick={() => {
                  if (!blocked)
                    set({ ...r, stores: on ? r.stores.filter((key) => key !== s.key) : [...r.stores, s.key] });
                }}
                className={
                  "flex w-full min-w-0 items-center gap-3 px-3 py-2.5 text-start !text-sm !font-normal !text-ink " +
                  (on ? "bg-accent/[.08]" : blocked ? "opacity-50" : "hover:bg-ink/[.04]")
                }
              >
                <span
                  aria-hidden
                  className={
                    "flex size-5 shrink-0 items-center justify-center rounded-md border text-xs font-bold " +
                    (on ? "border-accent bg-accent" : "border-ink/25 bg-pane")
                  }
                  style={on ? { color: "var(--accent-ink)" } : undefined}
                >
                  {on ? "✓" : ""}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{s.label}</span>
                  <span className="block truncate text-xs text-ink-2">{s.address}</span>
                </span>
                <span className="shrink-0 text-xs tabular-nums text-ink-2">{"~" + s.distance.toFixed(1) + " mi"}</span>
              </button>
            );
          })}
          {hidden > 0 && (
            <button
              type="button"
              onClick={() => showAll(true)}
              className="w-full px-3 py-2.5 text-center !text-sm !font-medium !text-ink-2 hover:bg-ink/[.04]"
            >
              Show {hidden} more
            </button>
          )}
        </div>
      )}
    </fieldset>
  );
}
export default function Setup({ query, zip, close }: { query: string; zip: string; close: () => void }) {
  const { isSignedIn, isLoaded } = useAuth();
  const [init] = useState(() => start(query, zip));
  const [r, set] = useState(init.r);
  const [step, move] = useState<Step>(init.step);
  const [local, wantStores] = useState(init.local);
  const [near, setNear] = useState<Nearby[] | null>(null);
  const [edits, setEdits] = useState<PriceEdits>({});
  const [error, fail] = useState("");
  const [pending, pay] = useState<Plan>();
  const [verified, passed] = useState(false);
  const [existing, member] = useState(false);
  const [checking, check] = useState(false);
  const [retry, bump] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const drag = useRef<number | null>(null);
  const first = useRef(false);
  const auth = !!isSignedIn || verified;
  const chosen = models.filter((m) => r.models.includes(m));
  const priceInvalid = invalidPrice(chosen, edits);
  const reach = !chosen.length ? 1 : step === 1 || priceInvalid ? 2 : 3;
  // The third step of a visitor is the picks to confirm with the email field under them. The plans open after the
  // code (the owner, 2026-12-30: picks and email first, the plan choice after).
  const emailStage = step === 3 && !auth;
  const waiting = step === 3 && auth && (checking || !isLoaded);
  const plansShown = step === 3 && !emailStage && !waiting && !existing;
  const save = useCallback(() => {
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({ at: Date.now(), r, step, focus: init.focus, local }));
    } catch {}
  }, [r, step, init.focus, local]);
  useEffect(() => {
    save();
  }, [save]);
  useEffect(() => {
    if (first.current) return;
    first.current = true;
    track("ps5_setup_open", { focused: init.focus || "none", step: init.step });
  }, [init]);
  useLayoutEffect(() => {
    const el = dialog.current!;
    const root = document.documentElement;
    root.classList.add("pokemon-setup-open");
    el.showModal();
    el.querySelector<HTMLElement>(".pokemon-dialog-head h2")?.focus({ preventScroll: true });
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
    focusStep();
  }
  // Leaving the options: a store ticked for consoles that are no longer picked is let go.
  function settle() {
    const kept = near
      ? r.stores.filter((key) => near.some((s) => s.key === key && s.models.some((m) => r.models.includes(m))))
      : r.stores;
    const saved = kept.length === r.stores.length ? r : { ...r, stores: kept };
    if (saved !== r) set(saved);
    trackOptions(setupRules(saved));
  }
  function jump(to: number) {
    if (pending || to === step || to > reach || to < 1) return;
    if (step === 3 && !auth && readPendingSignIn()?.href === setupResume) clearPendingSignIn();
    if (step === 1) track("ps5_products_selected", { models: chosen.join(",") });
    if (to === 3) settle();
    go(to as Step);
  }
  async function checkout(p: Plan) {
    if (pending) return;
    const rules = p === 5 ? standardOnly(setupRules(r)) : setupRules(r);
    // The selection is checked against the catalogue only. No step waits for a stock reading.
    const problem = selectionError(rules, p);
    if (problem) {
      fail(problem);
      return;
    }
    save();
    fail("");
    pay(p);
    try {
      track("ps5_checkout_start", { usd: p, models: chosen.length });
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
    if (p === 8 && !r.stores.length) {
      wantStores(true);
      go(2);
      return;
    }
    track("ps5_plan_selected", { usd: p, models: chosen.length, signed: auth });
    void checkout(p);
  }
  // A member edits the plan they have. Everyone else sees the plans: payment opens only from a plan tapped there.
  const known = useEffectEvent((isMember: boolean) => {
    member(isMember);
    fail("");
  });
  const unknown = useEffectEvent((e: unknown) => {
    fail(describeError(e));
  });
  useEffect(() => {
    if (!auth || step !== 3) return;
    const c = new AbortController();
    let active = true;
    const verify = async () => {
      check(true);
      try {
        const res = await post({ action: "status" }, "", AbortSignal.any([c.signal, AbortSignal.timeout(12500)]));
        if (active) known(!!res.member);
      } catch (e) {
        if (active) unknown(e);
      } finally {
        if (active) check(false);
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
    if (plansShown && !seen.current)
      track("ps5_plan_view", { models: r.models.length, local: r.stores.length > 0, member: false, signed: auth });
    seen.current = plansShown;
  }, [plansShown, r.models.length, r.stores.length, auth]);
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
  const heading = existing ? "My PS5 alerts" : "Set up PS5 alerts";
  const recommended = r.stores.length ? 8 : 5;
  const planName = (p: Plan) => (p === 8 ? "Online + nearby stores" : "Online alerts");
  // The third step's card (the owner, 2026-12-30): the consoles, drawn and counted, and the options under them. Each
  // row is the way back to its own step; nothing on the card says so. Before the code it also names the plan that
  // matches the picks.
  const faces = chosen.slice(0, 2);
  // The retailers the matching plan really watches: the same rules checkout sends.
  const online = standardOnly(setupRules(r)).shops.length;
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
        aria-label={"Edit consoles · " + chosen.length + (chosen.length === 1 ? " console" : " consoles")}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          {faces.map((m, i) => (
            <span key={m} className="flex min-w-0 items-center gap-3">
              <ConsoleThumb model={m} small />
              <span className="min-w-0 flex-1">
                {i === 0 && <span className="block truncate text-xs font-medium text-ink-3">Consoles</span>}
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
            {planName(recommended)} · ${recommended}/mo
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
        <section aria-label="Set up PS5 alerts" className="relative flex min-h-0 flex-1 flex-col">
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
                  "Choose your consoles",
                  "Alert preferences",
                  emailStage ? "Confirm your alerts" : "Choose a monthly plan",
                ][step - 1]
              }
            </h2>
            {emailStage && <p className="pokemon-sub !mt-0.5 text-sm text-ink-3">We’ll email you a 6-digit code.</p>}
            {step === 1 && (
              <>
                <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-2">
                  <span role="status">
                    {models.length} consoles · {sellers.length} US retailers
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
                        <ConsoleThumb model={m} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium">{label(m)}</span>
                          <span className="block text-xs leading-5 text-ink-2">{consoles[m].drive}</span>
                        </span>
                        <span className="text-end text-sm font-medium tabular-nums">
                          {money(consoles[m].msrp)}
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
                <Picks key={chosen.join(",")} chosen={chosen} edit={() => jump(1)} />
                {local && (
                  <Stores
                    r={r}
                    set={(next) => {
                      fail("");
                      set(next);
                    }}
                    near={near}
                    setNear={setNear}
                  />
                )}
                <h3 className="border-t border-line pt-3 font-semibold">Price limit</h3>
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
                      ps5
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
                  <p>You already have a PS5 plan. Edit your alerts in one place.</p>
                  <a className="btn btn-primary" href={psAccount}>
                    My PS5 alerts
                  </a>
                </div>
              ) : (
                <>
                  {/* Under the title only the number of consoles (the owner, 2026-12-30). */}
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5" data-plan-count="">
                    <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-semibold text-accent">
                      {chosen.length + (chosen.length === 1 ? " console" : " consoles")}
                    </span>
                  </p>
                  <div role="group" aria-label="Monthly PS5 plans" className="grid min-w-0 gap-2.5">
                    {plans.map((p) => {
                      const best = p === recommended;
                      const opening = pending === p;
                      const adds = p === 8 && !r.stores.length;
                      return (
                        <button
                          key={p}
                          type="button"
                          aria-label={(adds ? "Choose stores · $" : "Checkout · $") + p + "/mo · " + planName(p)}
                          disabled={!!pending}
                          aria-busy={opening}
                          onClick={() => pick(p)}
                          className={
                            "flex w-full items-center gap-3 rounded-2xl border px-4 py-3.5 text-start transition enabled:hover:border-accent enabled:active:scale-[0.99] disabled:cursor-wait " +
                            (best ? "border-accent bg-accent/[.065]" : "border-line-2 bg-[var(--pane-solid)]")
                          }
                        >
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="text-base font-semibold">{planName(p)}</span>
                              {best && (
                                <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] leading-4 font-semibold text-[var(--accent-ink)]">
                                  {p === 8 ? "Your stores" : "Lowest price"}
                                </span>
                              )}
                            </span>
                            <span className="mt-0.5 block text-sm text-ink-3">
                              {opening
                                ? "Opening…"
                                : p === 8
                                  ? r.stores.length
                                    ? r.stores.length + (r.stores.length === 1 ? " store ticked" : " stores ticked")
                                    : "Choose up to " + maxPlaces + " stores"
                                  : r.stores.length
                                    ? "Without the stores"
                                    : online + " US retailers"}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-baseline gap-0.5">
                            <strong className="display text-2xl tabular-nums">${p}</strong>
                            <span className="text-xs text-ink-3">/mo</span>
                          </span>
                          <span
                            aria-hidden
                            className={
                              "grid size-7 shrink-0 place-items-center rounded-full " +
                              (best ? "bg-accent text-[var(--accent-ink)]" : "bg-ink/8 text-ink-2")
                            }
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
                    <ul aria-label="Included in the plans" className="grid gap-2">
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
          {
            <div className="pokemon-actions shrink-0 space-y-2 border-t border-line bg-pane-solid px-4 py-3 sm:px-7 sm:py-4">
              {priceInvalid && step === 2 && (
                <p role="status" className="text-sm text-bad">
                  Correct or clear the highlighted prices.{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      const input = dialog.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
                      for (let d = input?.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true;
                      input?.focus();
                    }}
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
                    {chosen.length > 0 && (
                      <span className="block text-xs">{r.stores.length ? "$8/mo with stores" : "From $5/mo"}</span>
                    )}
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
          }
        </section>
      </div>
    </dialog>,
    document.body,
  );
}

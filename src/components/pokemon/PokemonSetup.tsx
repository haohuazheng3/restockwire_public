"use client";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { byId, plans, products, retailers, monitoredShops } from "@/lib/pokemon/catalog";
import { fastChecksTag } from "@/lib/pokemon/guides";
import { enabledRetailers, validRetailerSelection } from "@/lib/pokemon/retailerFilter";
import { localProduct } from "@/lib/pokemon/local";
import { lendsLocal } from "@/lib/pokemon/localOffer";
import { useLocalWatch } from "./useLocalWatch";
import { AlertPreferences } from "./AlertPreferences";
import { alertRouteLabels, preferenceView, validRoutes } from "@/lib/pokemon/alertRoutes";
import { FormatFilter } from "./FormatFilter";
import { ProductThumb } from "./ProductThumb";
import { SelectionSummary } from "./SelectionSummary";
import { pickPreview, previewCount, productFilter } from "@/lib/pokemon/picker";
import { priceGuide } from "@/lib/pokemon/prices";
import { parsePrice, priceText, supportsPriceLimit } from "@/lib/pokemon/options";
import { editedCaps, encodePriceRule, priceControls, type PriceChange, type PriceEdits } from "@/lib/pokemon/priceLimits";
import { MaxPrice, PricePresets, PriceSummary, revealPrice } from "./MaxPrice";
import { clearPendingSignIn } from "@/lib/signInResume";
import { clearVerificationDraft, readVerificationDraft, rememberVerificationDraft } from "@/lib/pokemon/verificationDraft";
import { selectionUrl } from "@/lib/pokemon/draft";
import PokemonSignIn from "./PokemonSignIn";
import "./SetupViewport.css";
import { track } from "@/lib/track";
import { goesToStripe } from "@/lib/pokemon/referral";
import { PlanBenefits } from "./PlanBenefits";
import { readCheckout } from "@/lib/pokemon/planCheckout";
import { productOrder } from "@/lib/pokemon/ordering";
import {
  expansions,
  maxPicks,
  setupPath,
  setupState,
  setupUrl,
  togglePick,
  toggleVisible,
  type SetupState,
} from "@/lib/pokemon/setup";

type Props = {
  initial: SetupState;
  signed?: boolean;
  cancelled?: boolean;
  dialog?: {
    onChange: (draft: SetupState) => void;
    onAuthenticated: () => void;
    onRefresh: () => void;
  };
};

async function saveDraft(state: SetupState) {
  // Do not block access to plans if the draft store is temporarily unavailable.
  try {
    const response = await fetch("/api/pokemon/setup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ selection: selectionUrl(state), nearby: state.nearby }),
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) track("pokemon_draft_error", { status: response.status });
  } catch {
    track("pokemon_draft_error", { status: 0 });
  }
}

function quantity(n: number, noun: string) {
  return n + " " + noun + (n === 1 ? "" : "s");
}

export function writeSetupHistory(
  history: Pick<History, "state" | "replaceState" | "pushState">,
  pokemonFlow: string,
  url: string,
  advance: boolean,
) {
  // Next augments each state object in place. Reusing one for both writes
  // bypasses its router on push, causing a reload to reopen the previous step.
  if (!advance) return history.replaceState({ pokemonFlow }, "", url);
  if (history.state?.pokemonFlow !== pokemonFlow) history.replaceState({ pokemonFlow }, "");
  history.pushState({ pokemonFlow }, "", url);
}

export function PokemonSetup({ initial, signed = false, cancelled, dialog }: Props) {
  const [state, setState] = useState<SetupState>(() =>
    initial.local && !initial.nearby && initial.step === 3 ? { ...initial, step: 2 } : initial);
  const [busy, setBusy] = useState(false);
  const verificationTimer = useRef<number | undefined>(undefined);
  const [error, setError] = useState("");
  const [priceEdits, setPriceEdits] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [showClosed, setClosed] = useState(cancelled);
  const section = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const latest = useRef(initial);
  const flow = useRef("");
  const pendingPriceUrl = useRef<number | undefined>(undefined);
  const embedded = !!dialog;
  const path = signed ? "/account/pokemon" : setupPath;
  const { ids, step, series, excludedRetailers = [], excludedRoutes = [] } = state;
  const selected = ids.map((id) => byId.get(id)!);
  // Another Costco pick gets the ZIP box too. Stores report one item: it joins the picks with the plan step.
  const lending = lendsLocal(ids, excludedRetailers);
  const local = useLocalWatch(lending ? [...ids, localProduct] : ids, excludedRetailers, initial.nearby, true, !!initial.local, true);
  const lent = lending && !!local.area;
  const borrowed = useRef(false);
  const view = preferenceView(ids, excludedRetailers, excludedRoutes, local.active);
  const { active: stores, repair } = view;
  const costcoOnly = stores.length === 1 && stores[0] === "costco";
  const localOnly = !!local.area && excludedRoutes.includes("shipping") && costcoOnly;
  const queuesOnly = !local.area && excludedRoutes.includes("shipping") && costcoOnly;
  const enabledTypes = [...view.routes.filter(r => !excludedRoutes.includes(r)).map(r => alertRouteLabels[r]),
    ...(local.area ? ["In store"] : [])];
  const preferencesInvalid = local.invalid || !validRetailerSelection(ids, excludedRetailers) || !validRoutes(ids, excludedRetailers, excludedRoutes, !!local.area);
  const priceable = ids.filter(supportsPriceLimit);
  const labels = ["Products", "Options", "Plan"];
  const smallest = plans.find((p) => p.limit >= ids.length)!;
  const priceInvalid = ids.some((id) => parsePrice(priceEdits[id] ?? "") === null);
  // Whether a plan can be bought never depends on the last stock check.
  const canPay = signed && !priceInvalid && !preferencesInvalid && !!ids.length;
  const reach = !ids.length ? 1 : step === 1 || priceInvalid || preferencesInvalid ? 2 : 3;
  const next = step === 3 ? selectionUrl(state) : setupPath;
  // The third step of a visitor is the picks to confirm with the email field under them. The plans open after the
  // code, for an account (the owner, 2026-12-30: picks and email first, the plan choice after).
  const emailStage = step === 3 && !signed;
  const plansShown = step === 3 && signed;
  // The speed tag. One statement for every pick: the interval of each retailer is not published.
  const checksLabel = localOnly ? "In-store stock" : queuesOnly ? "Verified queues" : excludedRoutes.includes("shipping") ? "Release alerts" : fastChecksTag;
  const matchProduct = productFilter(search, state.format);
  // Keep the incoming item visible without reordering cards while someone ticks them.
  const [priority, setPriority] = useState(() => [...initial.ids]);
  const [expanded, setExpanded] = useState(() => productOrder(initial.focus, initial.ids).open);
  const [more, setMore] = useState<string[]>([]);
  const [picksOnly, setPicksOnly] = useState(false);
  const filtering = !!search.trim() || series.length > 0 || picksOnly || !!state.format;
  // A search or explicit series filter spans the entire catalog, including
  // editions unavailable at the retailer that brought the shopper here.
  const { groups: ordered, context, count: matchCount } = productOrder(filtering ? undefined : state.focus, priority);
  const costcoPlan = step === 1 && state.focus === "costco" && !filtering && !ids.length && matchCount > 1
    ? plans.find((p) => p.limit >= matchCount)
    : undefined;
  const groups = ordered
    .filter((g) => !series.length || series.includes(g.series))
    .map((g) => ({
      ...g,
      items: g.items.filter((p) => (!picksOnly || ids.includes(p.id)) && matchProduct(p.id)),
    }))
    .filter((g) => g.items.length);
  const hiddenPicks = filtering ? selected.filter((p) => !groups.some((g) => g.items.includes(p))) : [];
  const singleAddPreview = previewCount(ids.length);

  // A standalone setup URL carries only the near flag. Rejoin the private ZIP
  // from this tab after hydration, and check its warehouses again before payment.
  const restoreLocal = useEffectEvent(() => {
    if (embedded || initial.step !== 3 || !initial.local || initial.nearby || latest.current !== initial) return;
    const saved = readVerificationDraft(false, selectionUrl(initial));
    if (!saved?.state.nearby) return;
    local.reset(saved.state.nearby);
    latest.current = { ...initial, nearby: saved.state.nearby };
    setState(latest.current);
  });
  useEffect(() => {
    const timer = window.setTimeout(restoreLocal, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (step !== 3 || signed) return;
    verificationTimer.current = rememberVerificationDraft(state, embedded);
    return () => window.clearTimeout(verificationTimer.current);
  }, [step, signed, state, embedded]);

  function renewVerification() {
    window.clearTimeout(verificationTimer.current);
    // Synchronous for the explicit retry button, which immediately reloads.
    verificationTimer.current = rememberVerificationDraft(state, embedded, true);
  }

  function update(value: SetupState, mode: "replace" | "advance" | "price" = "replace") {
    latest.current = value;
    setState(value);
    setError("");
    setClosed(false);
    if (dialog) {
      dialog.onChange(value);
      return;
    }
    window.clearTimeout(pendingPriceUrl.current);
    pendingPriceUrl.current = undefined;
    // Mark only entries from this visit. Back/forward changes the step while keeping
    // edits, but a separate product link must start from its own URL.
    flow.current ||= window.history.state?.pokemonFlow || crypto.randomUUID();
    if (mode === "price") {
      // A single drag can exceed WebKit's History API rate limit. Only the
      // shareable URL waits. Amounts and any navigation use the latest draft.
      pendingPriceUrl.current = window.setTimeout(() => {
        pendingPriceUrl.current = undefined;
        if (location.pathname === path) writeSetupHistory(window.history, flow.current, setupUrl(value, path), false);
      }, 200);
    } else {
      writeSetupHistory(window.history, flow.current, setupUrl(value, path), mode === "advance");
    }
  }
  function changeProducts(value: SetupState) {
    if (value.ids.length === 0) setPicksOnly(false);
    track("pokemon_products_changed", { products: value.ids.length });
    setPriceEdits((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => value.ids.includes(id))));
    update(value);
  }
  function focusStep() {
    setSearch("");
    setPicksOnly(false);
    requestAnimationFrame(() => {
      if (!embedded) section.current?.scrollIntoView({ block: "start" });
      title.current?.focus({ preventScroll: true });
    });
  }
  function move(to: number) {
    if (busy || to === step || to > reach || to < 1) return;
    if (step === 3 && !signed) { clearPendingSignIn(); clearVerificationDraft(); }
    // A ZIP that found no reporting store asks for nothing, the same as an empty one.
    // Back from the plan step returns the picks as they were ticked. The ZIP stays in its box, the plan stays chosen.
    const picks = to === 3 && lent ? togglePick(state, localProduct)
      : to < 3 && borrowed.current && ids.includes(localProduct) ? { ...togglePick(state, localProduct), usd: state.usd } : state;
    borrowed.current = to === 3 && lent;
    const draft = { ...picks, step: to as SetupState["step"], nearby: local.area,
      local: !!local.area };
    if (to === 3 && signed) void saveDraft(draft);
    update(draft, to > step ? "advance" : "replace");
    focusStep();
  }
  const focusRestoredStep = useEffectEvent(focusStep);
  useEffect(() => {
    if (embedded) return;
    function flush() {
      if (pendingPriceUrl.current === undefined) return;
      window.clearTimeout(pendingPriceUrl.current);
      pendingPriceUrl.current = undefined;
      if (location.pathname === path) writeSetupHistory(window.history, flow.current, setupUrl(latest.current, path), false);
    }
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.clearTimeout(pendingPriceUrl.current);
    };
  }, [embedded, path]);
  useEffect(() => {
    flow.current = window.history.state?.pokemonFlow || "";
    function restore(event: PopStateEvent) {
      window.clearTimeout(pendingPriceUrl.current);
      pendingPriceUrl.current = undefined;
      if (location.pathname !== path) return;
      let restored = setupState(Object.fromEntries(new URLSearchParams(location.search)));
      if (flow.current && event.state?.pokemonFlow === flow.current) {
        const draft = latest.current;
        const lastStep = !draft.ids.length ? 1 : priceInvalid ||
          !validRetailerSelection(draft.ids, draft.excludedRetailers) ||
          !validRoutes(draft.ids, draft.excludedRetailers, draft.excludedRoutes, !!draft.nearby) ? 2 : 3;
        restored = { ...draft, step: Math.min(restored.step, lastStep) as SetupState["step"] };
        window.history.replaceState({ pokemonFlow: flow.current }, "", setupUrl(restored, path));
      } else {
        flow.current = event.state?.pokemonFlow || "";
        setPriority(restored.ids);
        setExpanded(productOrder(restored.focus, restored.ids).open);
        setMore([]);
        setPriceEdits({});
      }
      if (!signed && latest.current.step === 3 && restored.step !== 3) { clearPendingSignIn(); clearVerificationDraft(); }
      latest.current = restored;
      setState(restored);
      setError("");
      setClosed(false);
      setBusy(false);
      focusRestoredStep();
    }
    function visible(e: PageTransitionEvent) {
      if (e.persisted) setBusy(false);
    }
    if (!embedded) window.addEventListener("popstate", restore);
    window.addEventListener("pageshow", visible);
    return () => {
      window.removeEventListener("popstate", restore);
      window.removeEventListener("pageshow", visible);
    };
  }, [path, priceInvalid, embedded, signed]);
  async function requestCheckout(usd: number, nearby: SetupState["nearby"]) {
    const response = await fetch("/api/pokemon", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "checkout",
        usd,
        ids,
        caps: state.caps,
        limits: state.priceRule && encodePriceRule(ids, state.priceRule),
        excludedRetailers,
        excludedRoutes,
        nearby,
      }),
    });
    return readCheckout(response);
  }
  async function authenticated() {
    dialog?.onChange(state);
    await saveDraft(state);
    clearVerificationDraft();
    // A verified address opens the plan choice for these picks: the sheet reloads as an account, the page moves to
    // the account view. Checkout opens only from a plan tapped there.
    if (dialog) {
      if (section.current?.closest("dialog[open]")) dialog.onAuthenticated();
    } else if (section.current) {
      window.location.replace(next.replace(setupPath, "/account/pokemon"));
    }
  }
  async function checkout(plan: (typeof plans)[number]) {
    if (!signed || busy || step !== 3 || !canPay || plan.limit < ids.length) return;
    track("pokemon_plan_selected", { usd: plan.usd, products: ids.length, signed: true });
    update({ ...state, usd: plan.usd });
    setBusy(true);
    setError("");
    try {
      const result = await requestCheckout(plan.usd, local.area);
      if (embedded && !section.current?.closest("dialog[open]")) return;
      if ("stale" in result) {
        if (dialog) dialog.onRefresh();
        else window.location.replace(next);
        return;
      }
      if ("url" in result) {
        if (goesToStripe(result.url)) track("pokemon_checkout_started", { usd: plan.usd, products: ids.length });
        window.location.assign(result.url);
        return;
      }
      setError(result.error || "Could not open checkout. Check your selection and try again.");
    } catch {
      setError("Could not connect to checkout. Your selection is still here.");
    }
    setBusy(false);
  }
  // The third step's card (the owner, 2026-12-30): the picks, drawn and counted, and the options under them. Each row
  // is the way back to its own step; nothing on the card says so. Before the code it also names the plan that holds
  // the picks and how often they are checked.
  const faces = selected.slice(0, 2);
  // A plan a link named shows on the card while it holds the picks; otherwise the smallest that does.
  const cardPlan = plans.find((p) => p.usd === state.usd && p.limit >= ids.length) ?? smallest;
  const cardRow = "flex w-full min-w-0 items-center gap-3 px-3.5 py-3 text-start transition enabled:hover:bg-ink/[0.035]";
  const picksCard = (withPlan: boolean) => (
    <div role="group" aria-label="Your alerts" className="pokemon-confirm overflow-hidden rounded-2xl border border-line-2 bg-[var(--pane-solid)]">
      <button type="button" disabled={busy} onClick={() => move(1)} className={cardRow}
        aria-label={"Edit products · " + quantity(ids.length, "product")}>
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          {faces.map((p, i) => (
            <span key={p.id} className="flex min-w-0 items-center gap-3">
              <ProductThumb id={p.id} small />
              <span className="min-w-0 flex-1">
                {i === 0 && <span className="block truncate text-xs font-medium text-ink-3">Products</span>}
                <span className="line-clamp-2 text-sm leading-snug font-medium">
                  {p.title}{i === faces.length - 1 && ids.length > faces.length ? " +" + (ids.length - faces.length) : ""}
                </span>
              </span>
            </span>
          ))}
        </span>
        <span className="display shrink-0 ps-1 text-2xl tabular-nums" aria-hidden>{ids.length}</span>
      </button>
      {withPlan && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-line-2 bg-accent/[0.06] px-3.5 py-3">
          <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-semibold text-accent">{cardPlan.limit} products · ${cardPlan.usd}/mo</span>
          <span className="rounded-full bg-warn/12 px-2.5 py-0.5 text-xs font-semibold text-warn">{checksLabel}</span>
          <span className="rounded-full bg-ok/10 px-2.5 py-0.5 text-xs font-semibold text-ok">Instant push alerts</span>
        </p>
      )}
    </div>
  );

  // Only the type of obstacle, never the typed price, ZIP, email or code.
  const obstacle = step !== 2 ? null : repair ? (repair.store ? "retailer" : "type")
    : local.invalid && !local.checking ? (local.zip.length < 5 ? "zip" : "area")
    : priceInvalid ? "price" : null;
  const latestObstacle = useRef<string | null>(null);
  useEffect(() => {
    if (obstacle === latestObstacle.current) return;
    latestObstacle.current = obstacle;
    if (obstacle) track("pokemon_options_blocked", { reason: obstacle });
  }, [obstacle]);

  const previousStep = useRef<number | null>(null);
  useEffect(() => {
    const key = step === 3 && signed ? 4 : step;
    if (key === previousStep.current) return;
    previousStep.current = key;
    track("pokemon_setup_step", { step, products: ids.length, signed });
  }, [step, ids.length, signed]);
  const plansSeen = useRef(false);
  useEffect(() => {
    if (plansShown && !plansSeen.current) track("pokemon_plans_viewed", { products: ids.length, signed });
    plansSeen.current = plansShown;
  }, [plansShown, ids.length, signed]);

  function resetFilters(only = false) {
    setSearch("");
    setPicksOnly(only);
    if (series.length || state.format) update({ ...state, series: [], format: "" });
  }

  return (
    <section
      ref={section}
      aria-label="Set up Pokémon alerts"
      className={embedded ? "relative flex min-h-0 flex-1 flex-col" : "pane relative scroll-mt-28 space-y-3 p-3.5 max-[359px]:p-2.5 sm:scroll-mt-24 sm:space-y-5 sm:p-6"}
    >
      <ol aria-label={"Step " + step + " of 3"} data-setup-stage={emailStage ? "email" : step} className={embedded ? "pokemon-steps grid shrink-0 grid-cols-3 gap-2 px-4 pb-2 sm:px-7 sm:pb-3" : "grid grid-cols-3 gap-1 rounded-2xl bg-[var(--fill-1)] p-1"}>
        {labels.map((label, i) => (
          <li key={label}>
            <button
              type="button"
              aria-current={step === i + 1 ? "step" : undefined}
              disabled={busy || i + 1 > reach}
              onClick={() => move(i + 1)}
              className={embedded ? "group min-h-11 w-full text-start disabled:cursor-default" :
                "flex min-h-10 w-full items-center justify-center gap-1 rounded-xl !text-xs !font-semibold sm:gap-2 sm:!text-sm " +
                (i + 1 === step ? "bg-pane !text-accent shadow-sm" : i + 1 < step ? "!text-accent" : "!text-ink-3")
              }
            >
              {embedded && (
                <span className="block h-1.5 overflow-hidden rounded-full bg-ink/8">
                  <span className={"block h-full rounded-full bg-accent transition-[width] duration-300 motion-reduce:transition-none " + (i < step ? "w-full" : "w-0")} />
                </span>
              )}
              <span className={embedded ? "mt-2 flex items-center gap-1.5 text-xs font-medium " +
                (i + 1 === step ? "text-ink" : i + 1 <= reach ? "text-ink-2 group-hover:text-ink" : "text-ink-3") : "contents"}>
                <span
                  aria-hidden="true"
                  className={
                    "grid size-5 shrink-0 place-items-center rounded-full text-[11px] " +
                    (i + 1 === step ? "bg-accent text-[var(--accent-ink)]" : i + 1 < step ? "bg-accent/10 text-accent" : "bg-ink/5")
                  }
                >
                  {i + 1 < step ? <Tick /> : i + 1}
                </span>
                {label}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div key={step} className={"step-in space-y-3" +
        (step === 2 ? " pokemon-prices" : step === 3 ? emailStage ? " pokemon-signin" : " pokemon-summary" : "") + (embedded ? " pokemon-stage min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-5 sm:px-7" : "")}>
        {showClosed && (
          <p role="status" className="rounded-xl bg-ink/5 p-3 text-sm">
            Checkout was closed. Your choices are still here.
          </p>
        )}
        <h2 className={embedded && step !== 3 ? "sr-only" : "display text-xl font-semibold outline-none sm:text-2xl" +
          (step === 2 ? " max-[359px]:sr-only" : "")} ref={title} tabIndex={-1}>
          {["Choose your products", "Alert preferences", emailStage ? "Confirm your alerts" : "Choose a monthly plan"][step - 1]}
        </h2>
        {emailStage && <p className="pokemon-sub !mt-0.5 text-sm text-ink-3">We’ll email you a 6-digit code.</p>}
        {step === 1 && (
          <>
            <div className="flex gap-2">
              <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-[var(--fill-1)] px-3 focus-within:ring-2 focus-within:ring-accent">
                <svg
                  viewBox="0 0 24 24"
                  className="size-4 shrink-0 text-ink-2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <circle cx="10" cy="10" r="7" />
                  <path d="M15 15 21 21" />
                </svg>
                <input
                  type="search"
                  className="min-w-0 flex-1 bg-transparent text-base !outline-none placeholder:text-sm"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  aria-label="Search products or stores"
                  placeholder="Name or item #"
                />
              </label>
              <label className="relative flex h-11 w-[36%] min-w-26 max-w-52 items-center rounded-xl border border-line-2 px-2.5 focus-within:ring-2 focus-within:ring-accent">
                <span aria-hidden="true" className="me-4 truncate text-sm">
                  {series.length > 1
                    ? series.length + " series"
                    : (expansions.find((g) => g.key === series[0])?.name ?? "All series")}
                </span>
                <span className="absolute end-2">
                  <Chevron />
                </span>
                <select
                  aria-label="Filter by series"
                  value={series.join(",")}
                  className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
                  onChange={(e) => update({ ...state, series: e.target.value ? [e.target.value] : [] })}
                >
                  <option value="">All series</option>
                  {series.length > 1 && <option value={series.join(",")}>{series.length} series</option>}
                  {expansions.map((g) => (
                    <option value={g.key} key={g.key}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <FormatFilter value={state.format ?? ""} onChange={(format) => update({ ...state, format })} />
            <div className="flex min-h-6 items-center justify-between gap-2 text-xs text-ink-2">
              <span role="status">
                {filtering ? "Showing " + groups.reduce((n, g) => n + g.items.length, 0) + " of " + products.length
                  : context ? (
                    <span className="inline-flex flex-wrap items-center gap-x-1.5">
                      <span className="rounded-full bg-accent/10 px-2.5 py-1 font-semibold text-accent">{context.label}</span>
                      <span>{quantity(matchCount, "product")}</span>
                    </span>
                  ) : quantity(products.length, "product") + " · " + monitoredShops.length + " US retailers"}
              </span>
              {filtering ? (
                <button type="button" className="!text-accent" onClick={() => resetFilters()}>
                  Clear filters
                </button>
              ) : ids.length > 0 ? (
                <button type="button" className="!font-medium !text-accent" onClick={() => resetFilters(true)}>
                  View picks ({ids.length})
                </button>
              ) : costcoPlan ? (
                <button
                  type="button"
                  className="min-h-11 !text-xs !font-semibold !text-accent"
                  aria-label={`Select all ${matchCount} Costco products for $${costcoPlan.usd}/mo`}
                  onClick={() => {
                    const matches = groups.filter((g) => !g.other);
                    changeProducts(toggleVisible(state, matches.flatMap((g) => g.items)));
                    setExpanded([...new Set([...expanded, ...matches.map((g) => g.key)])]);
                  }}
                >
                  Select all {matchCount} · ${costcoPlan.usd}/mo
                </button>
              ) : (
                <span>From ${plans[0].usd}/mo</span>
              )}
            </div>
            {hiddenPicks.length > 0 && (
              <button type="button" className="flex min-h-12 w-full items-center gap-2 rounded-xl bg-[var(--fill-1)] px-3 py-1.5 text-start" onClick={() => resetFilters(true)}>
                <ProductThumb id={hiddenPicks[0].id} small />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-xs font-semibold">{hiddenPicks[0].title}</span>
                  <span className="block text-xs text-ink-2">{hiddenPicks.length} selected outside these filters</span>
                </span>
                <span className="text-xs font-semibold text-accent">View picks →</span>
              </button>
            )}
            {ids.length >= maxPicks && (
              <p role="status" className="text-sm">
                All {maxPicks} slots full. Remove a product to add another.
              </p>
            )}
            {!groups.length && <p className="py-4 text-center text-sm">No matches. Try another filter.</p>}
            <div className="divide-y divide-line border-y border-line">
              {groups.map((g, groupIndex) => {
                const count = g.items.filter((p) => ids.includes(p.id)).length;
                const all = pickPreview(ids, g.items.map(p => p.id));
                const fits = !!all.price;
                const open = filtering || expanded.includes(g.key);
                const preview =
                  !filtering && !more.includes(g.key) && count <= 4 && !g.items.slice(4).some((p) => ids.includes(p.id));
                return (
                  <fieldset key={g.key} className="min-w-0">
                    <legend className="sr-only">{g.name}</legend>
                    {g.other && !groups[groupIndex - 1]?.other && (
                      <h3 className="pt-4 pb-1 text-xs font-semibold text-ink-2">Other products · {products.length - matchCount}</h3>
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className="flex min-h-13 min-w-0 flex-1 items-center gap-1.5 text-start disabled:cursor-default"
                        disabled={filtering}
                        aria-expanded={open}
                        aria-controls={"products-" + g.key}
                        onClick={() => setExpanded(open ? expanded.filter((k) => k !== g.key) : [...expanded, g.key])}
                      >
                        {!filtering && <Chevron open={open} />}
                        <span className="min-w-0 text-[15px] leading-tight font-semibold">{g.name}</span>
                        <span
                          className={
                            "rounded-full px-1.5 py-0.5 text-xs tabular-nums " +
                            (count ? "bg-accent/10 text-accent" : "bg-ink/5 text-ink-2")
                          }
                        >
                          {count ? count + "/" : ""}
                          {g.items.length}
                        </span>
                      </button>
                      {open && !search.trim() && !picksOnly && g.items.length > 1 && (
                        <button
                          type="button"
                          className="min-h-10 shrink-0 !text-xs !font-medium !text-accent disabled:opacity-60"
                          aria-label={(count < g.items.length ? "Select all " : "Clear all ") + g.name + " products" +
                            (context ? " · " + (g.other ? "Other products" : context.label) : "") +
                            (count < g.items.length && all.price ? " · " + all.total + " total · $" + all.price.usd + "/mo" : "")}
                          disabled={!fits}
                          onClick={() => {
                            changeProducts(toggleVisible(state, g.items));
                            if (!more.includes(g.key)) setMore([...more, g.key]);
                          }}
                        >
                          {!fits ? "Over " + maxPicks + " items" : count < g.items.length ? (
                            <span className="block text-end leading-4">
                              Select all {g.items.length}
                              <span className="block text-[11px] font-medium text-ink-2">{all.total} total · ${all.price?.usd}/mo</span>
                            </span>
                          ) : "Clear all"}
                        </button>
                      )}
                    </div>
                    <div id={"products-" + g.key} hidden={!open} className="pb-3">
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {g.items.map((p, index) => {
                          const price = priceGuide(p.id);
                          const on = ids.includes(p.id),
                            full = !on && ids.length >= maxPicks;
                          return (
                            <label
                              key={p.id}
                              className={
                                (preview && index >= 4 ? "hidden" : "flex") +
                                " relative cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 focus-within:ring-2 focus-within:ring-accent " +
                                (on
                                  ? "border-accent bg-pane"
                                  : full
                                    ? "cursor-not-allowed border-line opacity-60"
                                    : "border-line hover:border-line-2 hover:bg-ink/[.03]")
                              }
                            >
                              <input
                                type="checkbox"
                                checked={on}
                                disabled={full}
                                onChange={() => changeProducts(togglePick(state, p.id))}
                                className="absolute start-3 size-5 cursor-pointer opacity-0"
                                aria-label={p.title}
                              />
                              <span
                                className={
                                  "pointer-events-none grid size-5 shrink-0 place-items-center rounded-md border " +
                                  (on ? "border-accent bg-accent text-white" : "border-line-2 bg-pane")
                                }
                              >
                                {on && <Tick />}
                              </span>
                              <ProductThumb id={p.id} />
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium">{p.name}</span>
                                <span
                                  className="block text-xs leading-5 text-ink-2"
                                  title={p.stores.map((k) => retailers[k]).join(" · ")}
                                >
                                  {!g.other && context?.shops.length === 1 && p.stores.length > 1
                                    ? retailers[context.shops[0]] + " + " + (p.stores.length - 1) + " more"
                                    : p.stores.length > 2
                                    ? quantity(p.stores.length, "retailer")
                                    : p.stores.map((k) => retailers[k]).join(" · ")}
                                </span>
                              </span>
                              <span className="text-end text-sm font-medium tabular-nums">
                                {price.kind === "variant" ? "4 or 5" : "$" + priceText(price.cents)}
                                <span className="block text-xs font-normal text-ink-2">
                                  {price.kind === "variant" ? "packs" : price.kind === "msrp" ? "MSRP" : "Costco ref."}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      {g.items.length > 4 && !filtering && (
                        <button
                          type="button"
                          className="mt-1 min-h-10 w-full !text-sm !text-accent"
                          hidden={!preview}
                          onClick={() => setMore([...more, g.key])}
                        >
                          Show {g.items.length - 4} more
                        </button>
                      )}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <SelectionSummary key={ids.join(",")} state={state} edit={move} />
            <AlertPreferences setup ids={ids} excludedRoutes={excludedRoutes} excludedRetailers={excludedRetailers}
              local={local} zipLost={!!initial.local && !initial.nearby}
              onRoutes={(excludedRoutes) => update({ ...state, excludedRoutes })}
              onRetailers={(excludedRetailers) => update({ ...state, excludedRetailers })} />
            {priceable.length > 0 && <h3 className="border-t border-line pt-3 font-semibold">Price limit</h3>}
            <SetupPrices
              state={state}
              stores={stores}
              embedded={embedded}
              priceEdits={priceEdits}
              onChange={({ rule, edits }) => {
                setPriceEdits((previous) => ({ ...previous, ...edits }));
                update({ ...state, priceRule: rule, caps: editedCaps(state.caps, edits) }, "price");
              }}
            />
          </>
        )}
        {step === 3 && (
          <>
            {emailStage ? (
              // A visitor: the picks to confirm, then the email field and its button. The plans come after the code.
              <div className="mx-auto w-full max-w-md space-y-3">
                {picksCard(true)}
                <div className="pokemon-email">
                  <PokemonSignIn next={next} onAuthenticated={authenticated} onAttempt={renewVerification} />
                </div>
              </div>
            ) : (
              <>
                {/* An account: the plans fill the first screen, each row the button that opens its checkout.
                    Under the title only the number of products (the owner, 2026-12-30). */}
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5" data-plan-count="">
                  <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-semibold text-accent">{quantity(ids.length, "product")}</span>
                </p>
                <div role="group" aria-label="Monthly Pokémon plans" className="grid min-w-0 gap-2.5">
                  {plans.map((p) => {
                    const fits = p.limit >= ids.length;
                    const recommended = p === smallest;
                    const opening = busy && state.usd === p.usd;
                    return (
                      <button
                        key={p.usd}
                        type="button"
                        aria-label={"Checkout · $" + p.usd + "/mo · " + p.limit + " products"}
                        disabled={busy || !canPay || !fits}
                        aria-busy={opening}
                        onClick={() => void checkout(p)}
                        className={
                          "flex w-full items-center gap-3 rounded-2xl border px-4 py-3.5 text-start transition enabled:hover:border-accent enabled:active:scale-[0.99] disabled:cursor-not-allowed " +
                          (!fits ? "border-line opacity-55" : recommended
                            ? "border-accent bg-accent/[.065]" : "border-line-2 bg-[var(--pane-solid)]")
                        }
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-base font-semibold">{p.limit} products</span>
                            {recommended && <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] leading-4 font-semibold text-[var(--accent-ink)]">Lowest price</span>}
                          </span>
                          <span className="mt-0.5 block text-sm text-ink-3">
                            {opening ? "Opening…" : !fits ? "Too few slots" : p.limit === ids.length ? "Every slot used" : quantity(p.limit - ids.length, "extra slot")}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-baseline gap-0.5">
                          <strong className="display text-2xl tabular-nums">${p.usd}</strong>
                          <span className="text-xs text-ink-3">/mo</span>
                        </span>
                        <span aria-hidden className={"grid size-7 shrink-0 place-items-center rounded-full " + (recommended ? "bg-accent text-[var(--accent-ink)]" : "bg-ink/8 text-ink-2")}>
                          {opening ? <span className="spinner" /> : fits ? (
                            <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M6 3.5 10.5 8 6 12.5" />
                            </svg>
                          ) : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="rounded-xl bg-[var(--fill-1)] px-3 py-2.5 text-sm">
                  <PlanBenefits setup localOnly={localOnly} queuesOnly={queuesOnly} />
                </div>
            {step === 3 && local.invalid && signed && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-line p-3 text-sm" role="status">
                <span>{local.checking ? "Checking nearby stores…" : local.error || "Check your ZIP before checkout."}</span>
                {!local.checking && <button type="button" className="min-h-9 shrink-0 !font-semibold !text-accent" onClick={() => move(2)}>Review ZIP</button>}
              </div>
            )}
            {signed && !canPay && !local.invalid && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-line p-3 text-sm" role="status">
                <span>Check your alert options before checkout.</span>
                <button type="button" className="min-h-9 shrink-0 !font-semibold !text-accent" onClick={() => move(ids.length ? 2 : 1)}>Review options</button>
              </div>
            )}
            {plansShown && (
              <p className="text-xs leading-5 text-ink-2">
                Confirm on Stripe. Renews monthly in USD. Cancel anytime.{" "}
                <Link href="/refunds" target="_blank" className="text-accent">
                  Refund policy ↗
                </Link>
              </p>
            )}
                {picksCard(false)}
                  {signed && <details className="rounded-xl bg-[var(--fill-1)] px-3 py-2.5 text-sm">
                    <summary className="cursor-pointer text-sm text-accent">
                      Review products
                      <span className="ms-2 inline-block text-xs text-ink-2">
                        {checksLabel}
                      </span>
                    </summary>
                    <p className="mt-2 text-xs font-medium">
                      {enabledTypes.join(" · ")}
                    </p>
                    <ul className="my-2 space-y-1.5 text-sm">
                      {selected.map((p) => (
                        <li key={p.id} className="flex items-center gap-2.5">
                          <ProductThumb id={p.id} small />
                          <span className="min-w-0">
                            {p.title}
                            <span className="block text-xs text-ink-2">
                              {p.stores.filter((k) => stores.includes(k)).map((k) => retailers[k]).join(" · ")}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-xs text-ink-2">
                      Alert types vary by listing. Release alerts follow separate schedules. In-store checks cover Costco item 2007495. Queue alerts there require manual confirmation. Delivery depends on your phone and network.
                    </p>
                  </details>}
              </>
            )}
          </>
        )}
      </div>
      {<div className={embedded ? "pokemon-actions shrink-0 space-y-2 border-t border-line bg-pane-solid px-4 py-3 sm:px-7 sm:py-4" : "sticky bottom-0 z-10 -mx-1 space-y-2 border-t border-line bg-pane-solid px-1 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-3"}>
        {step === 1 && singleAddPreview.crossed && (
          <p className="text-center text-xs text-ink-2" role="status">
            Adding one more · {singleAddPreview.total} products from ${singleAddPreview.price?.usd}/mo
          </p>
        )}
        {step === 2 && repair && (
          <div role="alert" className="flex items-center justify-between gap-2 text-xs leading-4">
            <span className="min-w-0 text-bad">{repair.store ? "No retailer for " : "No alerts for "}{repair.product.title}.</span>
            <button type="button" className="min-h-9 max-w-[42%] shrink-0 !font-semibold !text-accent"
              onClick={() => update({ ...state, excludedRetailers: repair.excludedRetailers, excludedRoutes: repair.excludedRoutes })}>
              Enable {[repair.store && retailers[repair.store], repair.shipping && "Shipping"].filter(Boolean).join(" + ")}
            </button>
          </div>
        )}
        {step === 2 && !repair && local.invalid && (
          <div role="status" className="flex items-center justify-between gap-2 text-xs leading-4">
            <span className={local.checking ? "text-ink-2" : "text-bad"}>
              {local.checking ? "Checking nearby stores…" : local.error || "Check your ZIP."}
            </span>
            {!local.checking && !local.matches.length && <button type="button" className="min-h-9 shrink-0 !font-semibold !text-accent"
              onClick={() => section.current?.querySelector<HTMLInputElement>('input[autocomplete="postal-code"]')?.focus()}>
              Edit ZIP
            </button>}
          </div>
        )}
        {priceInvalid && step === 2 && !repair && !local.invalid && (
          <p role="status" className="text-sm text-bad">
            Correct or clear the highlighted prices.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => {
                const input = section.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
                for (let details = input?.closest("details"); details; details = details.parentElement?.closest("details")) {
                  details.open = true;
                }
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
            <Link href="/account/pokemon" className="underline">
              My alerts
            </Link>
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {step > 1 && (
            <button type="button" className="btn btn-ghost btn-sm sm:!px-5" onClick={() => move(step - 1)} disabled={busy}>
              Back
            </button>
          )}
          {step !== 3 && (
            <span className="me-auto text-sm text-ink-2" aria-live="polite">
              {ids.length + (lent && step === 2 ? 1 : 0)}
              <span className="max-[359px]:hidden"> selected</span>
              <span className="min-[360px]:hidden">/{maxPicks}</span>
              {ids.length > 0 && <span className="block text-xs">From ${smallest.usd}/mo</span>}
            </span>
          )}
          {step !== 3 && (
            <button
              type="button"
              className="btn btn-primary min-w-28 max-[359px]:min-w-20 max-sm:!px-3"
              disabled={step >= reach}
              onClick={() => move(step + 1)}
            >
              Next →
            </button>
          )}
        </div>
      </div>}
    </section>
  );
}

function Chevron({ open = false }: { open?: boolean }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={"size-4 shrink-0 text-ink-2 transition-transform " + (open ? "rotate-180" : "")}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m5 8 5 5 5-5" />
    </svg>
  );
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

function SetupPrices({ state, stores, embedded, priceEdits, onChange }: {
  state: SetupState;
  stores: ReturnType<typeof enabledRetailers>;
  embedded: boolean;
  priceEdits: PriceEdits;
  onChange: (value: PriceChange) => void;
}) {
  const { ids, caps, priceRule } = state;
  const prices = { ...priceControls(ids, caps, priceRule), change: onChange };
  const selected = ids.map((id) => byId.get(id)!);
  // A tin has no limit until its pack count is chosen, so its row starts open.
  const [open] = useState(() => prices.eligible.some((id) => priceGuide(id).kind === "variant") && !prices.rule.packs);
  const rows = (
      <ul className="divide-y divide-line">
        {selected.map((p) => {
          const value = priceEdits[p.id] ?? priceText(state.caps[p.id]);
          const product = (
            <span className="flex min-w-0 items-center gap-2.5">
              <ProductThumb id={p.id} small />
              <span className="min-w-0">
                <strong className="block text-sm font-semibold">{p.title}</strong>
                <span className="block text-xs leading-5 text-ink-2">
                  {p.stores.filter((k) => stores.includes(k)).map((k) => retailers[k]).join(" · ") ||
                    <span className="text-bad">Enable {p.stores.map((k) => retailers[k]).join(" or ")}</span>}
                </span>
              </span>
            </span>
          );
          const limit = <MaxPrice productId={p.id} product={p.title} value={value} controls={prices} />;
          return (
            <li key={p.id} className="py-2 first:pt-0 last:pb-0">
              {!supportsPriceLimit(p.id) ? (
                <div className="flex items-center justify-between gap-3 py-1">
                  {product}<span className="shrink-0 text-xs text-ink-2">Stock only</span>
                </div>
              ) : prices.multi ? (
                <details className={"group/price" + (embedded ? "" : " scroll-my-28")} onToggle={revealPrice}>
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-1 group-open/price:mb-2 [&::-webkit-details-marker]:hidden">
                    {product}
                    <PriceSummary value={value} custom={prices.custom.includes(p.id)} />
                  </summary>
                  {limit}
                </details>
              ) : <div className="space-y-2">{product}{limit}</div>}
            </li>
          );
        })}
      </ul>
  );
  return (
    <>
      <PricePresets ids={ids} controls={prices} />
      {prices.eligible.length ? (
        <details className="group/individual" open={open || undefined}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-accent [&::-webkit-details-marker]:hidden">
            {prices.multi ? "Set a price per product" : "Set an exact price"}
            <span className="me-auto text-xs font-normal text-ink-2">
              {prices.custom.length ? prices.custom.length + " custom" : prices.multi ? quantity(prices.eligible.length, "product") : ""}
            </span>
            <span className="transition-transform group-open/individual:rotate-180"><Chevron /></span>
          </summary>
          {rows}
        </details>
      ) : null /* Stock-only picks are already listed above the options. */}
    </>
  );
}

"use client";
import { useState, useEffect, useTransition, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { PendingLink as Link } from "@/components/ui/PendingLink";
import { PlanBenefits } from "@/components/pokemon/PlanBenefits";
import { ProductThumb } from "@/components/pokemon/ProductThumb";
import { localProduct, sameArea, type Area } from "@/lib/pokemon/local";
import { useLocalWatch } from "@/components/pokemon/useLocalWatch";
import { AlertPreferences } from "@/components/pokemon/AlertPreferences";
import { alertRouteLabels, alertRoutes, matchesRoutes, validRoutes, type AlertRoute } from "@/lib/pokemon/alertRoutes";
import { monitoredShops, retailers, type Retailer } from "@/lib/pokemon/catalog";
import { FormatFilter } from "@/components/pokemon/FormatFilter";
import type { ProductFormat } from "@/lib/pokemon/formats";
import { productFilter } from "@/lib/pokemon/picker";
import { validRetailerSelection } from "@/lib/pokemon/retailerFilter";

import { productMsrp } from "@/lib/pokemon/prices";
import { MaxPrice, MaxPriceHelp, PriceSummary, revealPrice } from "@/components/pokemon/MaxPrice";
import { parsePrice, priceText, supportsPriceLimit, type PriceCaps } from "@/lib/pokemon/options";
import { defaultPriceRule, priceControls, sharedLimit, type PriceControls, type PriceRule } from "@/lib/pokemon/priceLimits";
import { mergeChoices } from "@/lib/pokemon/setup";
import { Count, Section, openSection } from "@/components/alerts/Section";
import { BoxIcon, CardIcon, ShopIcon, StoreIcon, TagIcon, TruckIcon } from "@/components/account/icons";
import { Pill, SaveAlert, SavePill, SumBanner, type Saving } from "@/components/account/DashKit";
import { useAutosave } from "@/components/account/useAutosave";
import { DASHBOARD_GROUP } from "@/lib/dashboard";

type Props = {
  initialFormat?: ProductFormat;
  current: { usd: number; next: number | null; canceling: boolean; date: string; until: number } | null;
  choices: { id: string; name: string; pick?: boolean; stores: Retailer[]; path: string }[];
  saved: string[];
  savedCaps: PriceCaps;
  savedExcluded: Retailer[];
  savedArea?: Area | null;
  requestedArea?: Area | null;
  requestedLocal?: boolean;
  requestedExcluded?: Retailer[];
  savedRoutes?: AlertRoute[];
  requestedRoutes?: AlertRoute[];
  requestedCaps: PriceCaps;
  requestedIds: string[];
  limit: number;
  plan: number;
  plans: readonly { usd: number; limit: number }[];
  pending: boolean;
  notice?: "saved";
  onSaved?: (count: number) => void;
  renewalLimit?: number;
  /**
   * The member dashboard (owner, 2027-01-01): one folded row per aspect (products, price limits, retailers, alert
   * types, in-store stock, plan), all in the dashboard's one accordion. The rows have no save button: a pick is
   * sent as it is made. Without it the aspects show together in one card with its Save button (the lightbox a
   * member adds products from).
   */
  rows?: boolean;
  /** The row that comes first on the dashboard (notifications), placed under the sum line. */
  lead?: ReactNode;
};
/** What the server holds for a member: the products in order, their limits, what is switched off, the ZIP area. */
type Held = { ids: string[]; caps: PriceCaps; excludedRetailers: Retailer[]; excludedRoutes: AlertRoute[]; area?: Area | null };
const heldKey = (h: Held) => JSON.stringify([h.ids, h.ids.map((id) => h.caps[id] || 0), h.excludedRetailers, h.excludedRoutes,
  h.area ? [h.area.zip, h.area.miles, h.area.stores ? [...h.area.stores].sort() : null] : null]);
const CHECKING = "Checking stores…";
type Action = "save" | "invoices" | "change" | "resume" | "cancel";
type Confirmation = { action: "change"; usd: number } | { action: "cancel" | "resume" };
/** `keepalive`: the request is finished even if the page is left meanwhile (a dashboard pick being saved). */
function notify(action: Action | "confirm", payload: object = {}, keepalive = false) {
  return fetch("/api/pokemon", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...payload }),
    ...(keepalive ? { keepalive } : {}),
  });
}

function ConfirmPayment() {
  const router = useRouter();
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    let attempts = 0,
      stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const response = await notify("confirm");
        if (stopped) return;
        if (response.ok && (await response.json()).active) {
          router.refresh();
          return;
        }
      } catch {
        /* Signed webhook updates can still arrive while the browser is offline. */
      }
      if (stopped) return;
      router.refresh();
      if (++attempts < 5) timer = setTimeout(check, 5000);
      else setWaiting(true);
    }
    timer = setTimeout(check, 1500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [router]);
  return (
    <section className="pane space-y-3 p-6" role="status">
      <h2 className="text-xl font-semibold">{waiting ? "Payment is still processing" : "Confirming your payment"}</h2>
      <p className="text-sm text-ink-2">Your list will appear automatically. Please don’t pay again.</p>
      {waiting && (
        <div className="flex flex-wrap items-center gap-4">
          <button className="btn btn-primary btn-sm" onClick={() => window.location.reload()}>
            Check again
          </button>
          <Link className="text-accent" href="/contact">
            Payment help
          </Link>
        </div>
      )}
    </section>
  );
}

export function PokemonEditor({
  initialFormat = "",
  current,
  choices,
  saved: pageSaved,
  savedCaps: pageCaps = {},
  savedExcluded: pageExcluded,
  savedArea: pageArea, requestedArea, requestedLocal,
  requestedExcluded = [],
  savedRoutes: pageRoutes = [],
  requestedRoutes = [],
  requestedCaps = {},
  requestedIds,
  limit,
  plan,
  plans,
  pending,
  notice,
  onSaved,
  renewalLimit,
  rows = false,
  lead,
}: Props) {
  const router = useRouter();
  // What is saved. The card reads it from the page. The dashboard rows send every pick themselves, so they keep
  // their own record: what the page opened with, then each save that went through.
  const page: Held = { ids: pageSaved, caps: pageCaps, excludedRetailers: pageExcluded, excludedRoutes: pageRoutes, area: pageArea };
  const [held, hold] = useState(page);
  const { ids: saved, caps: savedCaps, excludedRetailers: savedExcluded, excludedRoutes: savedRoutes, area: savedArea } = rows ? held : page;
  const incoming = mergeChoices(saved, requestedIds, limit);
  const editor = useRef<HTMLElement>(null);
  const retailerPanel = useRef<HTMLDivElement>(null);
  const priceBody = useRef<HTMLDivElement>(null);
  const storesBody = useRef<HTMLDivElement>(null);
  // A link can ask for picks. The card ticks them and waits for its Save button. The rows send a pick the moment
  // it is ticked, so there the link's picks wait for one tap on "Add": a link alone never changes the alerts.
  const [ids, setIds] = useState(() => (rows ? saved : incoming.ids));
  const [excludedRetailers, setExcludedRetailers] = useState(savedExcluded);
  const [excludedRoutes, setExcludedRoutes] = useState(savedRoutes);
  const local = useLocalWatch(ids, excludedRetailers, savedArea, false, !rows && !!requestedLocal && !requestedArea && !incoming.full);
  const areaChanged = !sameArea(local.area, savedArea);
  const invalidRetailers = !validRetailerSelection(ids, excludedRetailers);
  const invalidPreferences = local.invalid || invalidRetailers || !validRoutes(ids, excludedRetailers, excludedRoutes, !!local.area);
  const routesChanged = excludedRoutes.join() !== savedRoutes.join();
  const offerRoutes = !incoming.full && requestedRoutes.length > 0 && !routesChanged &&
    requestedRoutes.join() !== savedRoutes.join();
  const retailersChanged = excludedRetailers.join() !== savedExcluded.join();
  // A shared setup link must never overwrite an existing member's store preferences.
  const offerFilter = !incoming.full && requestedExcluded.length > 0 && !retailersChanged &&
    requestedExcluded.join() !== savedExcluded.join();
  // Preserve existing limits on ordinary links. Only a single exact guide
  // preset may propose an edit to an existing product. Saving is still manual.
  const guidePick =
    requestedIds.length === 1 && requestedCaps[requestedIds[0]] &&
    requestedCaps[requestedIds[0]] === productMsrp(requestedIds[0]) ? requestedIds[0] : null;
  const [priceEdits, setPriceEdits] = useState<Record<string, string>>(() =>
    rows ? {} : Object.fromEntries(
      incoming.ids
        .filter((id) => (incoming.additions.includes(id) || guidePick === id) && requestedCaps[id])
        .map((id) => [id, priceText(requestedCaps[id])]),
    ),
  );
  const prices = ids.map((id) => supportsPriceLimit(id) ? parsePrice(priceEdits[id] ?? priceText(savedCaps[id])) : undefined);
  const invalidPrices = prices.includes(null);
  const caps: PriceCaps = Object.fromEntries(ids.flatMap((id, i) => (prices[i] ? [[id, prices[i]]] : [])));
  const [filter, setFilter] = useState("");
  const [format, setFormat] = useState<ProductFormat>(initialFormat);
  const [picksOnly, setPicksOnly] = useState(false);
  const [selectedOnly, setSelectedOnly] = useState(false);
  const [request, setRequest] = useState<Action | null>(null);
  const [updating, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const [priceRule, setPriceRule] = useState<PriceRule>();
  const controls: PriceControls = {
    ...priceControls(ids, caps, priceRule),
    change({ rule, edits }) {
      setPriceRule(rule);
      setPriceEdits((previous) => ({ ...previous, ...edits }));
      setConfirm(null);
      setError("");
    },
  };
  const busy = !!request || updating;
  const productsChanged = ids.length !== saved.length || ids.some((id, i) => id !== saved[i] || prices[i] !== savedCaps[id]);
  const dirty = productsChanged || retailersChanged || routesChanged || areaChanged || local.invalid;
  const saveLabel = productsChanged
    ? ids.length ? "Save " + ids.length + " product" + (ids.length === 1 ? "" : "s") : "Remove all products"
    : routesChanged || areaChanged ? "Save preferences" : retailersChanged ? "Save retailers" : saved.length ? "Products saved" : "Choose a product";
  const requested = requestedIds.length === 1 ? choices.find((p) => p.id === requestedIds[0]) : undefined;
  const nextLimit = renewalLimit ?? plans.find((p) => p.usd === current?.next)?.limit;
  const removedAtRenewal = nextLimit ? saved.slice(nextLimit) : [];
  const matchProduct = productFilter(filter, format);
  // Keep saved products at the top and in renewal order while edits are in progress.
  const ordered = [...choices].sort((a, b) => {
    const rank = (id: string) => {
      const i = incoming.ids.indexOf(id);
      return i < 0 ? choices.length : i;
    };
    return rank(a.id) - rank(b.id);
  });
  const visible = ordered.filter((p) => matchProduct(p.id) && (!picksOnly || p.pick) && (!selectedOnly || ids.includes(p.id)));
  const hiddenPicks = ids.filter((id) => !visible.some((p) => p.id === id));
  const choiceName = (id: string) => choices.find((p) => p.id === id)?.name;
  const confirmLimit = confirm?.action === "change" ? plans.find((p) => p.usd === confirm.usd)?.limit : undefined;
  function editRoutes(next: AlertRoute[]) {
    setExcludedRoutes(next);
    setError("");
    setConfirm(null);
  }
  function editRetailers(next: Retailer[]) {
    setExcludedRetailers(next);
    setError("");
    setConfirm(null);
  }
  async function post(action: Action, usd?: number) {
    if (busy || (action === "save" && (invalidPrices || invalidPreferences))) return;
    setRequest(action);
    setError("");
    try {
      const response = await notify(action, {
        usd,
        ids: action === "save" ? ids : undefined,
        caps: action === "save" ? caps : undefined,
        excludedRetailers: action === "save" && retailersChanged ? excludedRetailers : undefined,
        excludedRoutes: action === "save" && routesChanged ? excludedRoutes : undefined,
        nearby: action === "save" && areaChanged ? local.area : undefined,
        from: action === "change" && current ? { usd: current.usd, next: current.next, until: current.until } : undefined,
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Could not save your changes.");
        return;
      }
      if (data.url) {
        window.location.assign(data.url);
        return;
      }
      setConfirm(null);
      if (action === "save" && onSaved) {
        onSaved(ids.length);
        return;
      }
      startTransition(() => {
        router.replace(action === "save" ? "/account/pokemon?saved=1" : "/account/pokemon", { scroll: false });
        router.refresh();
      });
    } catch {
      setError("Check your connection and reload to retry.");
    } finally {
      setRequest(null);
    }
  }
  const reviewLabel = local.invalid ? (local.checking ? CHECKING : local.zip ? "Review ZIP" : "Enter ZIP") :
    invalidRetailers ? "Review retailer selection" : "Review alert types";
  // The rows send each pick as it is made. Nothing goes out while a price or a pick is not valid, or with no
  // product left: the saved alerts stay as they are until the picks are whole again.
  const autosaving = rows && limit > 0 && !pending;
  const stop = !autosaving ? "" : invalidPrices ? "Correct or clear the highlighted prices."
    : !ids.length && saved.length ? "Pick a product." : invalidPreferences ? reviewLabel : "";
  const auto = useAutosave<Held>({
    value: autosaving ? { ids, caps, excludedRetailers, excludedRoutes, area: local.area } : null,
    saved: autosaving ? held : null,
    keyOf: heldKey,
    problem: stop,
    // The filters and the area go only when they changed, as the Save button sent them. After a failed save
    // nobody knows which picks the server holds, so everything goes.
    async send(next, was, sure) {
      const response = await notify("save", {
        ids: next.ids,
        caps: next.caps,
        excludedRetailers: !sure || next.excludedRetailers.join() !== was.excludedRetailers.join() ? next.excludedRetailers : undefined,
        excludedRoutes: !sure || next.excludedRoutes.join() !== was.excludedRoutes.join() ? next.excludedRoutes : undefined,
        nearby: sure && sameArea(next.area, was.area) ? undefined : next.area ?? null,
      }, true);
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "Could not save your changes.");
    },
    describe: (e) => (e instanceof Error && e.name === "Error" ? e.message : "Check your connection."),
    onSaved: hold,
    settle: () => router.refresh(),
  });
  if (pending) return <ConfirmPayment />;
  function undo() {
    setIds(saved);
    setPriceRule(undefined);
    setPriceEdits({});
    setExcludedRetailers(savedExcluded);
    setExcludedRoutes(savedRoutes);
    local.reset(savedArea);
    setConfirm(null);
    setError("");
  }
  // The price that stops the save: on the dashboard it sits in the price row, in the card under its product.
  function showPrice() {
    const open = (root: HTMLElement | null) => {
      const input = root?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
      const details = input?.closest("details");
      if (details) details.open = true;
      input?.focus();
    };
    if (rows) {
      openSection("price");
      window.setTimeout(() => open(priceBody.current), 0);
      return;
    }
    setFilter("");
    setFormat("");
    setPicksOnly(false);
    setSelectedOnly(true);
    requestAnimationFrame(() => open(editor.current));
  }
  function reviewPreferences() {
    if (rows) {
      if (!local.invalid) return openSection(invalidRetailers ? "retailers" : "pokemon-preferences");
      openSection("stores");
      window.setTimeout(() => storesBody.current?.querySelector<HTMLInputElement>('input[autocomplete="postal-code"]')?.focus(), 0);
      return;
    }
    if (local.invalid) {
      retailerPanel.current?.querySelector<HTMLInputElement>('input[autocomplete="postal-code"]')?.focus();
      return;
    }
    retailerPanel.current?.querySelector<HTMLInputElement>("input:not(:checked)")?.focus({ preventScroll: true });
    retailerPanel.current?.scrollIntoView({ block: "start" });
  }
  const addLocal = ids.length < limit ? () => {
    setIds([...ids, localProduct]); editRetailers(excludedRetailers.filter(k => k !== "costco"));
  } : undefined;
  const priceDetails = (p: Props["choices"][number]) => {
    const price = priceEdits[p.id] ?? priceText(savedCaps[p.id]);
    const amount = parsePrice(price);
    return (
      <details className="group/price mt-1 scroll-mb-28" onToggle={revealPrice}>
        <summary className="ms-8 flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-accent group-open/price:ms-0 [&::-webkit-details-marker]:hidden">
          <span className={amount === null ? "text-bad" : ""}>
            {amount === null ? "Check price" : amount ? "Up to $" + priceText(amount) : "Any price"}
          </span>
          {controls.multi && controls.custom.includes(p.id) && <span className="text-xs text-ink-2">· Custom</span>}
          <span className="sr-only"> for {p.name}</span>
          <svg
            aria-hidden="true"
            className="size-4 transition-transform group-open/price:rotate-180"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </summary>
        <MaxPrice
          productId={p.id}
          product={p.name}
          disabled={busy}
          value={price}
          controls={controls}
        />
      </details>
    );
  };
  const planInner = current && (
    <>
      {!limit && <p className="text-sm text-warn">Check payment to resume alerts.</p>}
      {!!limit && current.canceling && <p className="text-sm">Alerts continue through {current.date}. No further charges.</p>}
      {limit > 0 && !!nextLimit && !current.canceling && (
        <div className="space-y-1 text-sm text-ink-2">
          <p>
            From {current.date}, ${current.next}/month covers your first {nextLimit} saved products.
          </p>
          {!!removedAtRenewal.length && <p>Alerts ending at renewal · {removedAtRenewal.map(choiceName).join(", ")}</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => post("invoices")}>
          {request === "invoices" ? "Opening billing…" : "Billing and invoices"}
        </button>
        <button
          className="btn btn-ghost btn-sm"
          disabled={busy}
          onClick={() => setConfirm({ action: current.canceling ? "resume" : "cancel" })}
        >
          {current.canceling ? "Resume renewal" : "Cancel Pokémon plan"}
        </button>
      </div>
      {confirm && confirm.action !== "change" && (
        <div className="space-y-3 rounded-xl bg-ink/5 p-4">
          <p>
            {confirm.action === "cancel"
              ? "Stop Pokémon renewal? " +
                (limit ? "Access ends " + current.date + "." : "")
              : "Resume Pokémon renewal at $" + (current.next ?? current.usd) + "/month on " + current.date + "?"}
          </p>
          {dirty && <p className="text-sm">Unsaved changes will be lost.</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => post(confirm.action)}>
              {confirm.action === "cancel" ? "Confirm cancellation" : "Confirm renewal"}
            </button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setConfirm(null)}>
              Go back
            </button>
          </div>
        </div>
      )}
      {limit > 0 && !current.canceling && (
        <section className="space-y-3 border-t border-line pt-4">
          <h2 className="text-xl font-semibold">Change plan</h2>
          <PlanBenefits />
          <p className="text-sm text-ink-2">
            Billed monthly in USD until canceled. Upgrades are prorated immediately. Downgrades start at renewal.
          </p>
          {!!current?.next && plans.some((p) => p.usd > current.usd) && (
            <p className="text-sm text-ink-2">Choose “Keep plan” to cancel the downgrade for free before upgrading.</p>
          )}
          <div className="grid gap-2 sm:grid-cols-3">
            {plans.map((p) => (
              <button
                key={p.usd}
                disabled={
                  busy || p.usd === (current?.next ?? current?.usd) || (!!current?.next && p.usd > current.usd)
                }
                className={
                  "flex flex-wrap items-center justify-between gap-1 rounded-2xl border p-3 text-left transition-colors enabled:hover:border-accent disabled:cursor-default sm:flex-col sm:items-start " +
                  (p.usd === (current.next ?? current.usd) || (confirm?.action === "change" ? confirm.usd : plan) === p.usd
                    ? "border-accent bg-accent/10"
                    : "border-line-2 disabled:opacity-60")
                }
                onClick={() => setConfirm({ action: "change", usd: p.usd })}
              >
                <span className="text-xs text-ink-2">
                  <strong className="text-xl font-semibold text-ink">${p.usd}</strong>/mo
                </span>
                <span className="text-sm">{p.limit} products</span>
                <span className="text-xs font-medium text-accent">
                  {current.next === p.usd
                    ? "Scheduled"
                    : current?.usd === p.usd
                      ? current.next
                        ? "Keep plan"
                        : "Current"
                      : "Change →"}
                </span>
              </button>
            ))}
          </div>
          {current && confirm?.action === "change" && (
            <div className="pane space-y-3 p-5">
              <h3 className="text-lg font-semibold">
                ${confirm.usd}/month · {confirmLimit} products
              </h3>
              <p>
                {confirm.usd > current.usd
                  ? "Stripe charges the prorated difference for this period. Your limit increases after payment."
                  : confirm.usd === current.usd
                    ? "Cancel the downgrade and keep your plan. No charge today."
                    : "New price starts " +
                      current.date +
                      ". No charge today. Only the first " +
                      confirmLimit +
                      " saved products will stay active at renewal."}
              </p>
              {dirty && (!rows || (auto.unsaved && !!stop && stop !== CHECKING)) &&
                <p className="text-sm text-ink-2">{rows ? "Finish your picks above first." : "Save or undo changes before switching."}</p>}
              <div className="flex flex-wrap gap-2">
                <button
                  className="btn btn-primary btn-sm"
                  disabled={busy || dirty || auto.status !== "saved"}
                  onClick={() => post("change", confirm.usd)}
                >
                  Confirm change
                </button>
                <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setConfirm(null)}>
                  Go back
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </>
  );
  // In the rows: the picks a link asked for that are not ticked yet, and whether they fit.
  const linked = rows ? incoming.ids.filter((id) => !ids.includes(id)) : [];
  const room = ids.length + linked.length <= limit;
  function addLinked() {
    setPriceEdits((previous) => ({ ...previous,
      ...Object.fromEntries(linked.filter((id) => requestedCaps[id]).map((id) => [id, priceText(requestedCaps[id])])) }));
    setIds([...ids, ...linked]);
    setConfirm(null);
    setError("");
  }
  const linkButton = "min-h-8 !text-sm !font-medium !text-accent hover:underline disabled:opacity-60";
  const noticesEl = (
    <>
      {requestedIds.length > 1 && limit > 0 && (
        <p role="status" className="pane p-4 text-sm">
          {incoming.full
            ? "Your saved list is unchanged. Swap products or upgrade to fit these picks."
            : incoming.additions.length
              ? rows ? (linked.length ? "Picks from your link." : "Adding these picks.") : "Save to add these picks to your plan."
              : "These products are already saved."}
          {incoming.additions.length > 0 && (
            <span className="mt-1 block text-ink-2">{incoming.additions.map(choiceName).join(" · ")}</span>
          )}
          {linked.length > 0 && (
            <button type="button" className="btn btn-primary btn-sm mt-2" disabled={busy || !room} onClick={addLinked}>
              Add to my alerts
            </button>
          )}
        </p>
      )}
      {requested && (
        <p className="text-sm text-ink-2">
          <strong>{requested.name}</strong> ·{" "}
          {!limit
            ? "Check billing to add this product."
            : saved.includes(requested.id)
              ? guidePick === requested.id && requestedCaps[requested.id] !== savedCaps[requested.id]
                ? rows ? (
                  <>
                    Limit from your link · ${priceText(requestedCaps[requested.id])}{" "}
                    <button type="button" className={linkButton} disabled={busy}
                      onClick={() => setPriceEdits((previous) => ({ ...previous, [requested.id]: priceText(requestedCaps[requested.id]) }))}>
                      Use this limit
                    </button>
                  </>
                ) : "Review the new price limit and save below."
                : "Already saved."
              : ids.includes(requested.id)
                ? rows ? "Adding to your alerts." : "Selected. Save below to start alerts."
                : ids.length >= limit ? "Free a slot to add this product." : rows ? (
                  <button type="button" className={linkButton} disabled={busy} onClick={addLinked}>Add to my alerts</button>
                ) : "Select below to add it."}
        </p>
      )}
    </>
  );
  const offerZip = requestedArea && local.eligible && !local.active && !sameArea(requestedArea, savedArea) &&
    <button type="button" data-private="true" className="mt-1 min-h-11 text-sm text-accent" disabled={busy}
      onClick={() => local.reset(requestedArea)}>Use setup ZIP {requestedArea.zip} · {requestedArea.stores
        ? requestedArea.stores.length + (requestedArea.stores.length === 1 ? " store" : " stores") : requestedArea.miles + " mi"}</button>;
  const offerTypes = offerRoutes && (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 text-sm text-ink-2">
      <span>Setup excludes {requestedRoutes.map((r) => alertRouteLabels[r]).join(", ")}.</span>
      <button type="button" className="min-h-11 font-medium text-accent" disabled={busy}
        onClick={() => editRoutes(requestedRoutes)}>Use setup alert types</button>
    </div>
  );
  const offerShops = offerFilter && (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 text-sm text-ink-2">
      <span>Setup excludes {requestedExcluded.map((s) => retailers[s]).join(", ")}.</span>
      <button
        type="button"
        className="min-h-11 font-medium text-accent"
        disabled={busy}
        onClick={() => editRetailers(requestedExcluded)}
      >
        Use setup filter
      </button>
    </div>
  );
  const finderEl = (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex w-full min-w-0 items-center gap-2 rounded-xl bg-[var(--input-bg)] px-3 py-2.5 focus-within:ring-2 focus-within:ring-accent sm:w-auto sm:flex-1">
          <svg
            className="size-4 shrink-0 text-ink-3"
            aria-hidden="true"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="2"
          >
            <circle cx="10" cy="10" r="7" />
            <path d="m15 15 6 6" />
          </svg>
          <input
            type="search"
            className="min-w-0 flex-1 bg-transparent text-base outline-none"
            aria-label="Find a product or retailer"
            placeholder="Product, store or item #"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <button type="button" className="chip chip-sm" aria-pressed={picksOnly} onClick={() => setPicksOnly((v) => !v)}>
          Top picks ({choices.filter((p) => p.pick).length})
        </button>
        <button className="chip chip-sm" aria-pressed={selectedOnly} onClick={() => setSelectedOnly((v) => !v)}>
          Selected ({ids.length})
        </button>
      </div>
      <div className="mt-3">
        <FormatFilter value={format} onChange={setFormat} />
        {hiddenPicks.length > 0 && (
          <button type="button" className="mt-2 min-h-10 text-start !text-xs !font-medium !text-accent"
            onClick={() => { setFilter(""); setFormat(""); setPicksOnly(false); setSelectedOnly(true); }}>
            {hiddenPicks.length} selected outside these filters · View picks →
          </button>
        )}
      </div>
      {ids.length >= limit && <p className="mt-3 text-sm text-ink-2">All slots are in use. Uncheck one to swap.</p>}
    </>
  );
  const listEl = (
    <div className="mt-3 divide-y divide-line">
      {!visible.length && (
        <div className="flex flex-wrap items-center gap-2 py-5">
          <span>No products match this view.</span>
          <button
            className="text-accent"
            onClick={() => {
              setFilter("");
              setFormat("");
              setSelectedOnly(false);
              setPicksOnly(false);
            }}
          >
            Show all
          </button>
        </div>
      )}
      {visible.map((p) => {
        const on = ids.includes(p.id);
        const enabled = p.stores.filter((s) => !excludedRetailers.includes(s) && (matchesRoutes(s, excludedRoutes) || (p.id === localProduct && s === "costco" && !!local.area)));
        const disabled = busy || (!on && ids.length >= limit);
        const price = priceEdits[p.id] ?? priceText(savedCaps[p.id]);
        const amount = parsePrice(price);
        return (
          <div key={p.id} className="py-3">
            <div className="flex items-center justify-between gap-3">
              <label
                className={
                  "flex min-h-11 min-w-0 flex-1 items-center gap-3 " +
                  (disabled ? "cursor-default text-ink-2" : "cursor-pointer hover:text-accent")
                }
              >
                <input
                  type="checkbox"
                  name="products"
                  value={p.id}
                  className="size-5 shrink-0 accent-accent"
                  checked={on}
                  disabled={disabled}
                  onChange={() => {
                    if (!on && supportsPriceLimit(p.id)) {
                      const rule = priceRule ?? (!saved.includes(p.id) && priceEdits[p.id] === undefined ? defaultPriceRule : undefined);
                      if (rule && !rule.custom.includes(p.id)) {
                        setPriceEdits((previous) => ({ ...previous, [p.id]: priceText(sharedLimit(p.id, rule)) }));
                        if (!priceRule && !ids.length) setPriceRule({ ...rule, custom: [] });
                      }
                    }
                    setIds(on ? ids.filter((id) => id !== p.id) : [...ids, p.id]);
                    if (on && ids.length === 1) setPriceRule(undefined);
                    setConfirm(null);
                    setError("");
                  }}
                />
                <ProductThumb id={p.id} />
                <span className="min-w-0">
                  <strong className="block text-sm">{p.name}</strong>
                  <span className={"block text-xs leading-relaxed " + (on && !enabled.length ? "text-bad" : "text-ink-2")}>
                    {(enabled.length ? enabled : p.stores).map((s) => retailers[s]).join(" · ")}
                    {!enabled.length && " · Alerts off"}
                  </span>
                  {on && nextLimit && ids.indexOf(p.id) >= nextLimit && !current?.canceling && (
                    <span className="text-xs text-ink-2">Above the next plan’s limit</span>
                  )}
                </span>
              </label>
              <Link
                href={p.path}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-11 shrink-0 items-center text-sm text-accent hover:underline"
                aria-label={"Stock for " + p.name + " (opens in a new tab)"}
              >
                Stock ↗
              </Link>
            </div>
            {on && !supportsPriceLimit(p.id) && (
              <p className="ms-8 text-xs text-ink-2">{p.id === localProduct && local.area ? "Nearby · " + local.chosen.length + (local.chosen.length === 1 ? " store · " : " stores · ") : ""}Check price at Costco</p>
            )}
            {on && supportsPriceLimit(p.id) && (rows ? (
              <button type="button" className="ms-8 flex min-h-10 items-center gap-1.5 !text-sm !font-medium !text-accent"
                onClick={() => openSection("price")}>
                <span className={amount === null ? "text-bad" : ""}>
                  {amount === null ? "Check price" : amount ? "Up to $" + priceText(amount) : "Any price"}
                </span>
                {controls.multi && controls.custom.includes(p.id) && <span className="text-xs text-ink-2">· Custom</span>}
                <span className="sr-only"> for {p.name}, under Price limits</span>
              </button>
            ) : priceDetails(p))}
          </div>
        );
      })}
    </div>
  );
  const topEl = (
    <>
      {error && (
        <p className="sticky top-24 z-10 rounded-xl border border-bad bg-[var(--pane)] p-4 text-sm text-bad shadow" role="alert">
          {error}
        </p>
      )}
      {notice === "saved" && !dirty && !rows && (
        <p role="status" className="rounded-2xl bg-ok/10 px-4 py-3 text-sm font-medium text-ok">
          {saved.length ? "Alert settings saved." : "No products selected. Your subscription continues."}
        </p>
      )}
    </>
  );
  const meterEl = (
    <>
      <div aria-hidden="true" className="mt-2 flex gap-1">
        {Array.from({ length: limit }, (_, i) => (
          <span
            key={i}
            className={"h-1.5 flex-1 rounded-full transition-colors " + (i < ids.length ? "bg-accent" : "bg-ink/10")}
          />
        ))}
      </div>
      {renewalLimit && ids.length > renewalLimit ? (
        <p className="mt-2 text-sm text-warn">Only your first {renewalLimit} products will stay active at renewal.</p>
      ) : null}
    </>
  );
  if (rows) {
    // One folded row per aspect. A pick shows at once and is sent at once; the sum line and the row summaries
    // say what is saved. The Retailers and Alert types rows list every retailer and every alert type, whatever
    // products are picked, and the in-store row is always there.
    const shopsOn = monitoredShops.filter((s) => !savedExcluded.includes(s) &&
      (matchesRoutes(s, savedRoutes) || (s === "costco" && !!savedArea && saved.includes(localProduct))));
    const types = alertRoutes.filter((r) => !savedRoutes.includes(r));
    const priced = ordered.filter((p) => ids.includes(p.id) && supportsPriceLimit(p.id));
    const keptPriced = saved.filter(supportsPriceLimit);
    const limits = [...new Set(keptPriced.map((id) => (savedCaps[id] ? "$" + priceText(savedCaps[id]) : "Any price")))];
    const preferences = {
      ids, excludedRoutes, excludedRetailers, local, addLocal, onRoutes: editRoutes, onRetailers: editRetailers, disabled: busy,
      onFull: () => openSection("products"),
    };
    // What still stops a save, in a few words; a tap on it opens the row it is in.
    const open = stop === CHECKING ? "" : stop;
    const saving: Saving = {
      status: auto.status, error: auto.error, unsaved: auto.unsaved || invalidPrices, problem: open, onRetry: auto.retry,
      onShow: invalidPrices ? showPrice : !ids.length ? () => openSection("products") : reviewPreferences,
    };
    return (
      <>
        {topEl}
        {!!limit && (
          <SumBanner
            figures={saved.length + " / " + limit + " products" +
              (shopsOn.length ? " × " + shopsOn.length + (shopsOn.length === 1 ? " retailer" : " retailers") : "")}
            note={types.map((r) => alertRouteLabels[r]).join(" · ")}
            state={saved.length || auto.unsaved || auto.status !== "saved" ? <SavePill {...saving} /> : <Pill>Choose a product</Pill>}
            alert={<SaveAlert {...saving} />}
          />
        )}
        {noticesEl}
        {lead}
        {!!limit && (
          <>
            <Section id="products" group={DASHBOARD_GROUP} icon={<BoxIcon />} title="Products" defaultOpen={false}
              badge={<Count n={saved.length} />}
              summary={saved.length ? saved.map(choiceName).filter(Boolean).join(" · ") : "None selected"}>
              {!ids.length && !!saved.length && (
                <p role="alert" className="mb-2 text-sm text-bad">Pick a product. Until then your saved alerts stay on.</p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-ink-2">Up to {limit} on your plan</span>
                <span className="text-sm font-semibold tabular-nums" aria-live="polite">
                  {ids.length} / {limit} selected
                </span>
              </div>
              {meterEl}
              {finderEl}
              {listEl}
            </Section>
            <Section id="price" group={DASHBOARD_GROUP} icon={<TagIcon />} title="Price limits" defaultOpen={false}
              summary={!saved.length ? "Pick a product first" : !keptPriced.length ? "Check price at Costco"
                : limits.length > 3 ? keptPriced.length + " limits" : limits.join(" · ")}>
              {/* A typed price is sent after a pause in the typing, on Enter, or when the box is left. */}
              <div ref={priceBody} className="space-y-2" onInput={auto.typing} onBlur={auto.flush}
                onKeyDown={(e) => { if (e.key === "Enter") auto.flush(); }}>
                {!ids.length && <p className="text-sm text-ink-2">Pick a product first.</p>}
                <MaxPriceHelp ids={ids} controls={controls} disabled={busy} />
                {!!priced.length && (
                  <div className="divide-y divide-line">
                    {priced.map((p) => {
                      const price = priceEdits[p.id] ?? priceText(savedCaps[p.id]);
                      return (
                        <details key={p.id} className="group/price scroll-mb-28 py-1.5" onToggle={revealPrice}>
                          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">
                            <ProductThumb id={p.id} />
                            <strong className="min-w-0 flex-1 text-sm">{p.name}</strong>
                            <PriceSummary value={price} custom={controls.multi && controls.custom.includes(p.id)} />
                          </summary>
                          <div className="pt-1.5">
                            <MaxPrice productId={p.id} product={p.name} disabled={busy} value={price} controls={controls} />
                          </div>
                        </details>
                      );
                    })}
                  </div>
                )}
              </div>
            </Section>
            <Section id="retailers" group={DASHBOARD_GROUP} icon={<ShopIcon />} title="Retailers" defaultOpen={false}
              badge={<Count n={shopsOn.length} />}
              summary={shopsOn.length ? shopsOn.map((k) => retailers[k]).join(" · ") : "None selected"}>
              <AlertPreferences {...preferences} part="retailers" />
              {offerShops}
            </Section>
            <Section id="pokemon-preferences" group={DASHBOARD_GROUP} icon={<TruckIcon />} title="Alert types" defaultOpen={false}
              badge={<Count n={types.length} />}
              summary={types.length ? types.map((r) => alertRouteLabels[r]).join(" · ") : "None selected"}>
              <AlertPreferences {...preferences} part="types" />
              {offerTypes}
            </Section>
            <Section id="stores" group={DASHBOARD_GROUP} icon={<StoreIcon />} title="In-store stock" defaultOpen={false}
              status={<Pill tone={savedArea ? "ok" : "mute"}>{savedArea ? "On" : "Off"}</Pill>}
              summary={savedArea
                ? <span data-private="true">{(savedArea.stores
                    ? savedArea.stores.length + (savedArea.stores.length === 1 ? " store" : " stores")
                    : savedArea.miles + " mi") + " · ZIP " + savedArea.zip}</span>
                : "Costco stores near you"}>
              <div ref={storesBody}>
                <AlertPreferences {...preferences} part="stores" />
                {offerZip}
              </div>
            </Section>
          </>
        )}
        {current && (
          <Section id="plan" group={DASHBOARD_GROUP} icon={<CardIcon />} title="Plan" defaultOpen={!limit || !!plan}
            summary={"$" + current.usd + "/month · " + (!limit ? "Check billing" : current.canceling ? "Ends " + current.date : nextLimit ? "$" + current.next + "/month from " + current.date : "Renews " + current.date)}>
            <div className="space-y-3">
              {planInner}
            </div>
          </Section>
        )}
      </>
    );
  }
  return (
    <>
      {topEl}
      {current && (
        <details className="pane group space-y-3 px-4 pb-4 pt-4 sm:px-5" open={!limit || !!plan || !!current.next}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="size-5" stroke="currentColor" strokeWidth="1.8" fill="none">
                <rect x="2" y="5" width="20" height="14" rx="3" />
                <path d="M2 10h20M6 15h4" />
              </svg>
            </span>
            <span className="me-auto">
              <strong className="block font-semibold">Pokémon plan and billing</strong>
              <span className="mt-0.5 block text-sm text-ink-2">
                ${current.usd}/month · {limit ? (current.canceling ? "Ends " : "Renews ") + current.date : "Check billing"}
              </span>
            </span>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-5 shrink-0 text-ink-2 transition-transform group-open:rotate-180"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </summary>
          {planInner}
        </details>
      )}
      {noticesEl}
      {!!limit && (
        <section ref={editor} className={onSaved ? undefined : "pane p-4 sm:p-5"}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold tracking-tight">Your products</h2>
            <span className="text-sm font-semibold tabular-nums" aria-live="polite">
              {ids.length} / {limit} selected
            </span>
          </div>
          {meterEl}
          <div id="pokemon-preferences" ref={retailerPanel} className="mt-3 scroll-mt-28">
            <AlertPreferences ids={ids} excludedRoutes={excludedRoutes} excludedRetailers={excludedRetailers}
              local={local} addLocal={addLocal}
              onRoutes={editRoutes} onRetailers={editRetailers} disabled={busy} />
            {offerZip}
            {offerTypes}
            {offerShops}
          </div>
          {controls.multi && (
            <details className="group/limits mt-2">
              <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1 text-sm font-medium text-accent [&::-webkit-details-marker]:hidden">
                Bulk price limits
                <svg
                  className="size-4 transition-transform group-open/limits:rotate-180"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </summary>
              <MaxPriceHelp ids={ids} controls={controls} disabled={busy} />
            </details>
          )}
          {finderEl}
          {listEl}
          <div className="sticky bottom-0 z-10 mt-2 space-y-2 border-t border-line bg-pane-solid pb-[max(.5rem,env(safe-area-inset-bottom))] pt-3">
            {invalidPrices && (
              <p className="text-sm text-bad" role="status">
                Correct or clear the highlighted prices.{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={showPrice}
                >
                  Show price
                </button>
              </p>
            )}
            {invalidPreferences && (
              <button
                type="button"
                className="min-h-10 text-sm text-bad underline"
                onClick={reviewPreferences}
              >
                {reviewLabel}
              </button>
            )}
            {productsChanged && !ids.length && <p className="text-sm">Alerts will stop. Your subscription continues.</p>}
            <div className="flex items-center gap-2">
              {dirty && (
                <button
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={undo}
                >
                  Undo
                </button>
              )}
              <button
                disabled={busy || !dirty || invalidPrices || invalidPreferences}
                className="btn btn-primary flex-1"
                onClick={() => post("save")}
              >
                {request === "save" ? "Saving…" : saveLabel}
              </button>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

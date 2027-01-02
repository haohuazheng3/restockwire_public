"use client";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Icon, SetupLink } from "./Bits";
import { AlertTypes, Products, Retailers, Stores, offeredSellers, optionError } from "./Choices";
import { PriceLimit, invalidPrice, type PriceEdits } from "./Price";
import {
  type Plan,
  type Route,
  item,
  planName,
  shopNames,
  routeLabel,
  label,
  localRoute,
  psAccount,
} from "@/lib/ps5/catalog";
import { defaults, maxPlaces, type Rules, type Nearby, standardOnly, chosenMethods } from "@/lib/ps5/rules";
import { capLabel } from "@/lib/ps5/limits";
import { describeError, forget, post } from "@/lib/ps5/client";
import { PhonePushSetup } from "@/components/push/PhonePushSetup";
import { useOpenPushInApp } from "@/components/push/useOpenPushInApp";
import { usePush } from "@/components/push/usePush";
import { Count, Section, openSection } from "@/components/alerts/Section";
import { BellIcon, BoxIcon, CardIcon, ShopIcon, StoreIcon, TagIcon, TruckIcon } from "@/components/account/icons";
import { Pill, SaveAlert, SavePill, SumBanner, type Saving } from "@/components/account/DashKit";
import { useAutosave } from "@/components/account/useAutosave";
import { DASHBOARD_GROUP } from "@/lib/dashboard";
import { track } from "@/lib/track";

// My PS5 alerts: one accordion of folded rows, each about one thing (the owner, 2027-01-01: the layout of the
// other dashboard, row by row). Nothing opens a dialog, and nothing has a save button (the owner, 2027-01-01): a
// pick shows at once and saves at once, and the sum line says how that went. The Retailers and Alert types rows
// list everything the section has, whatever is picked. Only what charges money keeps a button: the upgrade and
// the plan changes.
type Account = {
  usd: Plan;
  next: 5 | null;
  active: boolean;
  status: string;
  renewal: string;
  canceling: boolean;
};
type Props = {
  plan?: Account;
  email: string;
  settings?: { rules: Rules; email_on: boolean; push_on: boolean; paused: boolean };
  local: string[];
  publicKey: string;
  paid: boolean;
};
type Change = "cancel" | "resume" | "downgrade" | "keep";
/** What a Standard member picks for Plus. It stays apart from the saved rules until the upgrade is paid. */
type LocalPicks = Pick<Rules, "stores" | "zip" | "miles"> & { routes: Route[] };
type Hint = { row: string; text: string };
/** The rules as one string, whatever order the picks were made in. */
const keyOf = (r: Rules) =>
  JSON.stringify([
    [...r.models].sort(),
    [...r.shops].sort(),
    [...r.routes].sort(),
    [...r.stores].sort(),
    r.zip,
    r.miles,
    r.models.map((m) => r.caps[m]),
  ]);
const plural = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
const CHECKING = "Checking stores…";
/** The rules with a Standard member's Plus picks in them: what the upgrade saves. */
const withLocal = (r: Rules, p: LocalPicks): Rules => ({
  ...r,
  routes: [...r.routes.filter((k) => !localRoute(k)), ...p.routes],
  shops: [
    ...new Set([
      ...r.shops.filter((s) => s !== "costco"),
      ...(p.routes.includes("pickup") ? (["target"] as const) : []),
      ...(p.routes.includes("in-store") ? (["costco"] as const) : []),
    ]),
  ],
  stores: p.stores,
  zip: p.zip,
  miles: p.miles,
});
/** A tap that cannot stand is not taken: the last console, retailer or alert type stays on. */
function refused(next: Rules, plus: boolean): Hint | null {
  if (!next.models.length) return { row: "consoles", text: "One console stays on." };
  if (!offeredSellers(next).some((s) => next.shops.includes(s)))
    return { row: "retailers", text: "One retailer stays on." };
  if (next.routes.includes("shipping") && !next.shops.some((s) => item(s, "pro").paths.includes("shipping")))
    return { row: "retailers", text: "One shipping retailer stays on." };
  if (!plus && !next.routes.includes("shipping")) return { row: "types", text: "Shipping stays on." };
  if (plus && !next.routes.some(localRoute)) return { row: "types", text: "Pickup or in-store stays on." };
  return null;
}
/** Why the picks cannot be saved as they stand. Nothing is sent while this is set, and the saved rules stay. */
function problemOf(r: Rules, value: Rules, near: Nearby[] | null, plus: boolean, badPrice: boolean) {
  if (badPrice) return "Correct or clear the highlighted prices.";
  if (plus && r.routes.some(localRoute)) {
    if (!/^\d{5}$/.test(r.zip)) return "Enter a 5-digit ZIP.";
    if (!r.stores.length) return "Pick a store.";
    if (!near) return CHECKING;
  }
  return optionError(value, near, plus);
}
/** The row a problem is in. */
const rowOf = (problem: string) =>
  problem.includes("price")
    ? "price"
    : problem.startsWith("Choose pickup") || problem.startsWith("Choose shipping or")
      ? "types"
      : /ZIP|store/.test(problem)
        ? "stores"
        : problem.includes("console")
          ? "consoles"
          : /retailer|Best Buy/.test(problem)
            ? "retailers"
            : "types";

export function Dashboard(props: Props) {
  const { plan, settings, paid, local, publicKey, email } = props;
  const router = useRouter();
  const [waiting, setWaiting] = useState(!!(paid && !plan?.active));
  const [message, note] = useState(""),
    [error, fail] = useState(""),
    [pending, busy] = useState("");
  const [action, ask] = useState<Change>();
  // A Standard member adding nearby stores: the picks for Plus, until the upgrade is paid or put off.
  const [plusPicks, setPlus] = useState<LocalPicks | null>(null);
  // What the server holds, as far as this page knows: the rules it opened with, then each save that went through.
  const [held, hold] = useState(settings?.rules);
  // This page has saved since it opened. Its own record is then newer than the page data it gets back.
  const [mine, setMine] = useState(false);
  // Counts the times the draft started again, so the price boxes drop what was typed.
  const [round, turn] = useState(0);
  const [rules, change] = useState<Rules>(settings?.rules ?? defaults(["disc"]));
  const [edits, setEdits] = useState<PriceEdits>({});
  const [nearby, stores] = useState<Nearby[] | null>(null);
  const [editorError, warn] = useState("");
  // A tap that was not taken, and the row it was in.
  const [hint, setHint] = useState<Hint | null>(null);
  // A switch shows its new side at once; the page data catches up after the request.
  const [flip, setFlip] = useState<{ push?: boolean; paused?: boolean }>({});
  const clearMessage = () => {
    note("");
    fail("");
    warn("");
  };
  const confirmBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => note(""), 3200);
    return () => window.clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (action) confirmBox.current?.scrollIntoView({ block: "nearest" });
  }, [action]);
  function review(choice: Change) {
    clearMessage();
    ask(choice);
  }
  const base = settings?.rules;
  // The page came back with other rules. Before anything was saved from here they are the newer ones and the
  // picks start again from them; after that this page's record is the newer one, and a pick is never put back.
  const baseKey = base ? keyOf(base) : "";
  const [seen, see] = useState(baseKey);
  if (seen !== baseKey) {
    see(baseKey);
    if (base && !mine) {
      if (!held || keyOf(rules) === keyOf(held)) {
        change(base);
        setEdits({});
        turn(round + 1);
      }
      hold(base);
    }
  }
  const flags = settings ? settings.push_on + "," + settings.paused : "";
  const [flagsSeen, seeFlags] = useState(flags);
  if (flagsSeen !== flags) {
    seeFlags(flags);
    setFlip({});
  }
  const usd = plan?.usd;
  const plus = usd === 8;
  // What goes to the server: a Standard plan has no local options, and a local option counts once it has a store.
  const shape = (r: Rules) => (plus ? chosenMethods(r) : standardOnly(r));
  const editing = !!plan?.active && !!held;
  const value = shape(rules);
  const badPrice = invalidPrice(rules.models, edits);
  const problem = editing ? problemOf(rules, value, nearby, plus, badPrice) : "";
  const auto = useAutosave<Rules>({
    value: editing ? value : null,
    saved: held ? shape(held) : null,
    keyOf,
    problem,
    send: async (r) => {
      await post({ action: "save", rules: r }, "", undefined, true);
    },
    describe: describeError,
    onSaved(r) {
      hold(r);
      setMine(true);
    },
    settle: () => router.refresh(),
  });
  const push = usePush(publicKey, "ps5");
  useOpenPushInApp(push, "notifications");
  const used = useRef(false);
  useEffect(() => {
    if (!paid) return;
    if (plan?.active) {
      forget();
      if (!used.current) {
        used.current = true;
        track("ps5_membership_activated", { usd: plan.usd });
      }
      window.history.replaceState(null, "", psAccount);
      return;
    }
    if (!waiting) return;
    let tries = 0,
      cancel = false;
    const sync = async () => {
      try {
        if ((await post({ action: "confirm" })).active && !cancel) {
          router.refresh();
          return;
        }
      } catch {}
      if (cancel) return;
      if (++tries < 6) timer = window.setTimeout(sync, 3000);
      else setWaiting(false);
    };
    let timer = window.setTimeout(sync, 800);
    return () => {
      cancel = true;
      clearTimeout(timer);
    };
  }, [plan?.active, plan?.usd, paid, waiting, router]);
  // The requests that are not a pick: a test, a switch, the upgrade and the plan changes.
  async function submit(event: string, fields: object = {}, success = "Updated") {
    if (pending) return false;
    busy(event);
    clearMessage();
    try {
      const result = await post({ action: event, ...fields });
      if (result.url) {
        location.assign(result.url);
        return true;
      }
      if (event === "upgrade" && "rules" in fields) {
        const r = fields.rules as Rules;
        change(r);
        hold(r);
        setMine(true);
        setPlus(null);
      }
      note(success);
      ask(undefined);
      router.refresh();
      return true;
    } catch (e) {
      if (event === "upgrade") warn(describeError(e));
      else fail(describeError(e));
      return false;
    } finally {
      busy("");
    }
  }
  async function toggle(channel: "push" | "pause", enabled: boolean) {
    const side = channel === "push" ? "push" : "paused";
    setFlip((f) => ({ ...f, [side]: enabled }));
    // Not saved: the switch goes back to where it was.
    if (!(await submit("notify", { channel, enabled }))) setFlip((f) => ({ ...f, [side]: !enabled }));
  }
  if (!plan?.active && paid)
    return (
      <div className="ps-panel ps-empty">
        <h2>{waiting ? "Confirming your plan…" : "Payment still syncing"}</h2>
        <p>Check the status here before starting another checkout.</p>
        <button disabled={waiting} className="btn btn-primary" onClick={() => setWaiting(true)}>
          {waiting ? "Checking…" : "Check payment"}
        </button>
      </div>
    );
  if (!plan || ["canceled", "incomplete_expired"].includes(plan.status))
    return (
      <div className="ps-panel ps-empty">
        <h2>{plan ? "Your plan ended" : "Choose your PS5"}</h2>
        <p>Standard $5/month · Plus $8/month</p>
        <SetupLink />
        {plan && (
          <button className="ps-link" onClick={() => submit("portal")}>
            Past invoices
          </button>
        )}
        {error && (
          <p role="alert" className="ps-error">
            {error}
          </p>
        )}
      </div>
    );
  const standard = usd === 5;
  // The upgrade as it would be saved: the picks on the page plus the local ones.
  const plusRules = standard && plusPicks ? withLocal(rules, plusPicks) : null;
  const checkingPlus = !!plusRules && plusRules.stores.length > 0 && nearby === null;
  // A pick is shown at once. The effect that follows the render sends it, or holds it while something is missing.
  function edit(next: Rules) {
    const stop = refused(next, plus);
    if (stop) {
      setHint(stop);
      return;
    }
    setHint(null);
    // A local alert type gets its store in the stores row.
    if (plus && next.routes.some((k) => localRoute(k) && !rules.routes.includes(k))) openSection("stores");
    change(next);
  }
  // A Standard member taps a Plus option: the stores row opens with the upgrade in it. Nothing is charged
  // and nothing is saved until "Upgrade and pay difference".
  function startUpgrade(k: Route = "in-store") {
    clearMessage();
    setHint(null);
    if (!plusPicks) stores(null);
    setPlus({
      stores: plusPicks?.stores ?? [],
      zip: plusPicks?.zip ?? "",
      miles: plusPicks?.miles ?? 25,
      routes: [...new Set([...(plusPicks?.routes ?? []), k])],
    });
    openSection("stores");
  }
  const pickLocal = (next: Rules) => {
    warn("");
    setPlus({ routes: next.routes.filter(localRoute), stores: next.stores, zip: next.zip, miles: next.miles });
  };
  function payUpgrade() {
    if (!plusRules) return;
    const r = chosenMethods(plusRules);
    const stop = optionError(r, nearby, true);
    if (stop) {
      warn(stop);
      return;
    }
    void submit("upgrade", { rules: r }, "Plus is active.");
  }
  const confirmations: Record<Change, [string, string, string]> = {
    cancel: [
      "Cancel PS5 alerts?",
      "Keep access through " + plan.renewal + ". You won’t be charged for the next month.",
      "Cancel subscription",
    ],
    resume: [
      "Resume renewal?",
      "Your next renewal is $" + (plan.next ?? plan.usd) + " on " + plan.renewal + ".",
      "Resume renewal",
    ],
    downgrade: [
      "Switch to Standard?",
      "Keep Plus through " +
        plan.renewal +
        ". Local checks then stop and Standard renews at $5/month. No credit is issued.",
      "Switch next month",
    ],
    keep: ["Keep Plus?", "Plus renews at $8/month on " + plan.renewal + ". No extra charge today.", "Keep Plus"],
  };
  // The sum line and the row summaries say what is saved; the tiles show the picks as they are tapped.
  const kept = shape(held ?? rules);
  const shops = offeredSellers(kept).filter((s) => kept.shops.includes(s));
  const caps = [...new Set(kept.models.map((m) => capLabel(kept.caps[m])))];
  const places = kept.stores.map(
    (k) => nearby?.find((s) => s.key === k)?.label ?? local[base?.stores.indexOf(k) ?? -1] ?? "Store",
  );
  // A local type ticked without a store: the rest is saved, and it joins once its store is picked.
  const waitingFor = plus ? rules.routes.find((k) => localRoute(k) && !value.routes.includes(k)) : undefined;
  const open =
    problem === CHECKING
      ? ""
      : problem ||
        (waitingFor === "pickup"
          ? "Pick a Target store for pickup alerts."
          : waitingFor
            ? "Pick a Costco store for in-store alerts."
            : "");
  const saving: Saving = {
    status: auto.status,
    error: auto.error,
    // A price that is not valid never reaches the rules, so it is counted here.
    unsaved: editing && (badPrice || keyOf(plus ? rules : value) !== keyOf(kept)),
    problem: open,
    onRetry: auto.retry,
    onShow: () => openSection(rowOf(open)),
  };
  // In its row: the tap that was not taken, or what the picks still need.
  const rowNote = (row: string) =>
    hint?.row === row ? (
      <p role="status" className="ps-small ps-row-note">
        {hint.text}
      </p>
    ) : saving.unsaved && open && row !== "price" && rowOf(open) === row ? (
      <p role="alert" className="ps-error ps-row-note">
        {open}
      </p>
    ) : null;
  const pushOn = flip.push ?? !!settings?.push_on;
  const paused = flip.paused ?? !!settings?.paused;
  const planLine = !plan.active
    ? "Check your payment method in Billing."
    : plan.canceling
      ? "Ends " + plan.renewal
      : plan.next
        ? "Standard starts " + plan.renewal + " at $5/month."
        : "Renews " + plan.renewal;
  return (
    <>
      {editing && (
        <SumBanner
          figures={plural(kept.models.length, "console") + " × " + plural(shops.length, "retailer")}
          note={
            kept.routes.map((k) => routeLabel[k]).join(" · ") +
            (kept.stores.length ? " · " + plural(kept.stores.length, "store") : "")
          }
          state={<SavePill {...saving} />}
          alert={<SaveAlert {...saving} />}
        />
      )}
      {settings && plan.active && (
        <Section
          id="notifications"
          group={DASHBOARD_GROUP}
          icon={<BellIcon />}
          title="Notifications"
          defaultOpen={false}
          status={
            <>
              {paused && <Pill tone="warn">Paused</Pill>}
              <Pill tone="ok">Email on</Pill>
              <Pill tone={pushOn ? "ok" : "mute"}>{pushOn ? "Push on" : "Push off"}</Pill>
            </>
          }
        >
          <div className="ps-row ps-channel">
            <Icon name="mail" size={21} />
            <div className="ps-copy">
              <b>Email</b>
              <small>{email}</small>
            </div>
            <button
              disabled={!!pending}
              className="ps-link"
              onClick={() => submit("email-test", {}, "Test email sent.")}
            >
              Test
            </button>
            <span className="rounded-full bg-ok/10 px-2.5 py-1 text-xs font-medium text-ok">On</span>
          </div>
          <div className="ps-row ps-channel">
            <Icon name="phone" size={21} />
            <div className="ps-copy">
              <b>Phone Push</b>
              <small>
                {push.status === "on"
                  ? "Connected on this device"
                  : push.status === "needs-install"
                    ? "Turns on in the Home Screen app"
                    : "Connect this device"}
              </small>
            </div>
            {push.status === "on" ? (
              <button className="ps-link" disabled={push.busy} onClick={() => push.sendTest()}>
                Test
              </button>
            ) : (
              <PhonePushSetup push={push} />
            )}
            {(push.status === "on" || pushOn) && (
              <button
                type="button"
                role="switch"
                aria-label="PS5 Phone Push alerts"
                className="ps-switch"
                disabled={!!pending}
                aria-checked={pushOn}
                onClick={() => toggle("push", !pushOn)}
              >
                <span />
              </button>
            )}
          </div>
          <div className="ps-row">
            <div className="ps-copy">
              <b>{paused ? "Alerts paused" : "Alerts on"}</b>
              {paused && <small>Your subscription still renews unless canceled.</small>}
            </div>
            <button className="ps-link" disabled={!!pending} onClick={() => toggle("pause", !paused)}>
              {paused ? "Resume alerts" : "Pause alerts"}
            </button>
          </div>
          {push.status === "on" && !pushOn && (
            <p className="ps-small">Turn on the switch to receive PS5 alerts on connected devices.</p>
          )}
          {(push.error || push.notice) && (
            <p role="status" className="ps-small">
              {push.error || push.notice}
            </p>
          )}
        </Section>
      )}
      {editing && (
        <>
          <Section
            id="consoles"
            group={DASHBOARD_GROUP}
            icon={<BoxIcon />}
            title="Consoles"
            badge={<Count n={kept.models.length} />}
            summary={kept.models.length ? kept.models.map((m) => label(m)).join(" · ") : "None selected"}
            defaultOpen={false}
          >
            <Products r={rules} set={edit} keep />
            {rowNote("consoles")}
          </Section>
          <Section
            id="price"
            group={DASHBOARD_GROUP}
            icon={<TagIcon />}
            title="Price limits"
            summary={caps.length ? caps.join(" · ") : "Pick a console first"}
            defaultOpen={false}
          >
            {/* A typed price saves after a pause in the typing, on Enter, or when the box is left. */}
            <div onInput={auto.typing} onBlur={auto.flush} onKeyDown={(e) => e.key === "Enter" && auto.flush()}>
              <PriceLimit key={round} r={rules} set={edit} edits={edits} onEdits={setEdits} />
            </div>
          </Section>
          <Section
            id="retailers"
            group={DASHBOARD_GROUP}
            icon={<ShopIcon />}
            title="Retailers"
            badge={<Count n={shops.length} />}
            summary={shops.length ? shops.map((s) => shopNames[s]).join(", ") : "None selected"}
            defaultOpen={false}
          >
            <Retailers
              r={rules}
              set={edit}
              heading={false}
              all
              plus={standard ? () => startUpgrade("in-store") : undefined}
            />
            {rowNote("retailers")}
          </Section>
          <Section
            id="types"
            group={DASHBOARD_GROUP}
            icon={<TruckIcon />}
            title="Alert types"
            badge={<Count n={kept.routes.length} />}
            summary={kept.routes.length ? kept.routes.map((k) => routeLabel[k]).join(" · ") : "None selected"}
            defaultOpen={false}
          >
            <AlertTypes
              r={rules}
              set={edit}
              standard={standard}
              heading={false}
              plus={standard ? startUpgrade : undefined}
            />
            {rowNote("types")}
          </Section>
          <Section
            id="stores"
            group={DASHBOARD_GROUP}
            icon={<StoreIcon />}
            title="Nearby stores"
            badge={standard ? undefined : <Count n={kept.stores.length} />}
            status={standard ? <Pill tone="accent">Plus</Pill> : undefined}
            summary={
              standard
                ? "Pickup and in-store alerts"
                : kept.stores.length
                  ? places.join(" · ") + " · " + kept.miles + " mi around " + kept.zip
                  : "Up to " + maxPlaces + " stores"
            }
            defaultOpen={false}
          >
            {plusRules ? (
              <>
                <AlertTypes r={plusRules} set={pickLocal} local />
                <Stores r={plusRules} set={pickLocal} near={nearby} setNear={stores} canRemove={false} />
                <p className="ps-small ps-row-note">
                  Plus starts now. Stripe charges the prorated difference today, then $8/month from {plan.renewal}.
                </p>
                {editorError && (
                  <p role="alert" className="ps-error ps-row-note">
                    {editorError}
                  </p>
                )}
                <div className="ps-buttons">
                  <button className="btn btn-primary btn-sm" disabled={!!pending || checkingPlus} onClick={payUpgrade}>
                    {pending === "upgrade"
                      ? "Saving…"
                      : checkingPlus
                        ? "Checking stores…"
                        : "Upgrade and pay difference"}
                  </button>
                  <button type="button" className="ps-link" disabled={!!pending} onClick={() => setPlus(null)}>
                    Not now
                  </button>
                </div>
              </>
            ) : standard ? (
              <div className="ps-buttons" style={{ marginTop: 0 }}>
                <button disabled={!!pending} className="btn btn-ghost btn-sm" onClick={() => startUpgrade()}>
                  Upgrade to Plus
                </button>
                <span className="ps-small">Plus · $8/month</span>
              </div>
            ) : rules.routes.some(localRoute) ? (
              <>
                <Stores r={rules} set={edit} near={nearby} setNear={stores} canRemove={false} heading={false} />
                {rowNote("stores")}
              </>
            ) : (
              <div className="ps-buttons" style={{ marginTop: 0 }}>
                <button type="button" className="ps-link" onClick={() => openSection("types")}>
                  Choose pickup or in-store
                </button>
              </div>
            )}
          </Section>
        </>
      )}
      <Section
        id="plan"
        group={DASHBOARD_GROUP}
        icon={<CardIcon />}
        title="Plan"
        summary={planName(plan.usd) + " · $" + plan.usd + "/month · " + planLine}
        defaultOpen={false}
      >
        <div className="ps-between">
          <b>
            {planName(plan.usd)} · ${plan.usd}/month
          </b>
          <button className="ps-link" disabled={!!pending} onClick={() => submit("portal")}>
            Billing
          </button>
        </div>
        <p className="ps-small" style={{ marginTop: 6 }}>
          {planLine}
        </p>
        <div className="ps-buttons">
          {plan.active &&
            !plan.canceling &&
            (plan.next ? (
              <button disabled={!!pending} className="btn btn-ghost btn-sm" onClick={() => review("keep")}>
                Keep Plus
              </button>
            ) : plan.usd === 8 ? (
              <button disabled={!!pending} className="btn btn-ghost btn-sm" onClick={() => review("downgrade")}>
                Switch to Standard
              </button>
            ) : (
              <button disabled={!!pending} className="btn btn-ghost btn-sm" onClick={() => startUpgrade()}>
                Upgrade to Plus
              </button>
            ))}
          <button disabled={!!pending} className="ps-link" onClick={() => review(plan.canceling ? "resume" : "cancel")}>
            {plan.canceling ? "Resume renewal" : "Cancel subscription"}
          </button>
        </div>
        {action && (
          <div className="ps-confirm" ref={confirmBox}>
            <b>{confirmations[action][0]}</b>
            <p>{confirmations[action][1]}</p>
            <div className="ps-buttons">
              <button className="btn btn-primary btn-sm" disabled={!!pending} onClick={() => submit(action)}>
                {confirmations[action][2]}
              </button>
              <button className="ps-link" disabled={!!pending} onClick={() => ask(undefined)}>
                Go back
              </button>
            </div>
          </div>
        )}
      </Section>
      {(message || error || pending) && (
        <div className={"ps-notice" + (error ? " ps-error" : "")} role="status">
          {error || message || "Saving…"}
          {error && (
            <button className="ps-icon-btn" type="button" aria-label="Dismiss" onClick={clearMessage}>
              <Icon name="cross" size={17} />
            </button>
          )}
        </div>
      )}
    </>
  );
}

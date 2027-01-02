"use client";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Icon, SetupLink } from "./Bits";
import { AlertTypes, Products, Retailers, optionError } from "./Choices";
import { PriceLimit, type PriceEdits, invalidPrice } from "./Price";
import { type Plan, planName, prices, sellers, shopNames, routeLabel, label, gpuAccount } from "@/lib/gpu/catalog";
import { defaults, normalizeRules, type Rules } from "@/lib/gpu/rules";
import { capLabel } from "@/lib/gpu/limits";
import { describeError, forget, post } from "@/lib/gpu/client";
import { PhonePushSetup } from "@/components/push/PhonePushSetup";
import { useOpenPushInApp } from "@/components/push/useOpenPushInApp";
import { usePush } from "@/components/push/usePush";
import { Count, Section, openSection } from "@/components/alerts/Section";
import { BellIcon, BoxIcon, CardIcon, ShopIcon, TagIcon, TruckIcon } from "@/components/account/icons";
import { Pill, SaveAlert, SavePill, SumBanner, type Saving } from "@/components/account/DashKit";
import { useAutosave } from "@/components/account/useAutosave";
import { DASHBOARD_GROUP } from "@/lib/dashboard";
import { track } from "@/lib/track";

// My graphics card alerts: the PS5 dashboard with cards in it, as one accordion of folded rows, each about one
// thing. One plan, online retailers only, so there are no stores and no plan changes. Email is always on and has
// no switch; Phone Push is the optional extra. Nothing has a save button (the owner, 2027-01-01): a pick shows at
// once and saves at once, and the sum line says how that went. The Retailers and Alert types rows list every
// retailer and every alert type, whatever cards are picked.
type Account = {
  usd: Plan;
  active: boolean;
  status: string;
  renewal: string;
  canceling: boolean;
};
type Props = {
  plan?: Account;
  email: string;
  settings?: { rules: Rules; email_on: boolean; push_on: boolean; paused: boolean };
  publicKey: string;
  paid: boolean;
};
type Change = "cancel" | "resume";
/** The rules as one string, whatever order the picks were made in. */
const keyOf = (r: Rules) =>
  JSON.stringify([[...r.models].sort(), [...r.shops].sort(), [...r.routes].sort(), r.models.map((m) => r.caps[m])]);
const plural = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
type Hint = { row: string; text: string };
/** A tap that cannot stand is not taken: the last card, the last retailer and shipping stay on. */
function refused(next: Rules): Hint | null {
  if (!next.models.length) return { row: "cards", text: "One card stays on." };
  if (!next.shops.length) return { row: "retailers", text: "One retailer stays on." };
  if (!next.routes.includes("shipping")) return { row: "types", text: "Shipping stays on." };
  return null;
}
/** The row a problem is in. */
const rowOf = (problem: string) =>
  problem.includes("price")
    ? "price"
    : problem.includes("card")
      ? "cards"
      : /retailer|Best Buy/.test(problem)
        ? "retailers"
        : "types";

export function Dashboard(props: Props) {
  const { plan, settings, paid, publicKey, email } = props;
  const router = useRouter();
  const [waiting, setWaiting] = useState(!!(paid && !plan?.active));
  const [message, note] = useState(""),
    [error, fail] = useState(""),
    [pending, busy] = useState("");
  const [action, ask] = useState<Change>();
  // What the server holds, as far as this page knows: the rules it opened with, then each save that went through.
  const [held, hold] = useState(settings?.rules);
  // This page has saved since it opened. Its own record is then newer than the page data it gets back.
  const [mine, setMine] = useState(false);
  // Counts the times the draft started again, so the price boxes drop what was typed.
  const [round, turn] = useState(0);
  const [rules, change] = useState<Rules>(settings?.rules ?? defaults(["5090"]));
  const [edits, setEdits] = useState<PriceEdits>({});
  // A tap that was not taken, and the row it was in.
  const [hint, setHint] = useState<Hint | null>(null);
  // A switch shows its new side at once; the page data catches up after the request.
  const [flip, setFlip] = useState<{ push?: boolean; paused?: boolean }>({});
  const clearMessage = () => {
    note("");
    fail("");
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
  const editing = !!plan?.active && !!held;
  // A typed price that the rules would refuse is not sent, and the saved rules stay.
  const badPrice = invalidPrice(rules.models, edits);
  const problem = !editing ? "" : badPrice ? "Correct or clear the highlighted prices." : optionError(rules);
  const auto = useAutosave<Rules>({
    value: editing ? rules : null,
    saved: held ?? null,
    keyOf,
    problem,
    send: async (value) => {
      await post({ action: "save", rules: normalizeRules(value) }, "", undefined, true);
    },
    describe: describeError,
    onSaved(value) {
      hold(value);
      setMine(true);
    },
    settle: () => router.refresh(),
  });
  const push = usePush(publicKey, "gpu");
  useOpenPushInApp(push, "notifications");
  const used = useRef(false);
  useEffect(() => {
    if (!paid) return;
    if (plan?.active) {
      forget();
      if (!used.current) {
        used.current = true;
        track("gpu_membership_activated", { usd: plan.usd });
      }
      window.history.replaceState(null, "", gpuAccount);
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
  // The requests that are not a pick: a test, a switch, and the plan actions.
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
      note(success);
      ask(undefined);
      router.refresh();
      return true;
    } catch (e) {
      fail(describeError(e));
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
        <h2>{plan ? "Your plan ended" : "Choose your cards"}</h2>
        <p>
          {planName(prices[0])} · ${prices[0]}/month
        </p>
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
  // A pick is shown at once. The effect that follows the render sends it, or holds it while a price is wrong.
  function edit(next: Rules) {
    const stop = refused(next);
    setHint(stop);
    if (!stop) change(next);
  }
  const confirmations: Record<Change, [string, string, string]> = {
    cancel: [
      "Cancel graphics card alerts?",
      "Keep access through " + plan.renewal + ". You won’t be charged for the next month.",
      "Cancel subscription",
    ],
    resume: ["Resume renewal?", "Your next renewal is $" + plan.usd + " on " + plan.renewal + ".", "Resume renewal"],
  };
  // The sum line and the row summaries say what is saved; the tiles show the picks as they are tapped.
  const kept = held ?? rules;
  const shops = sellers.filter((s) => kept.shops.includes(s));
  const caps = [...new Set(kept.models.map((m) => capLabel(kept.caps[m])))];
  const saving: Saving = {
    status: auto.status,
    error: auto.error,
    // A price that is not valid never reaches the rules, so it is counted here.
    unsaved: auto.unsaved || (editing && badPrice),
    problem,
    onRetry: auto.retry,
    onShow: () => openSection(rowOf(problem)),
  };
  // In its row: the tap that was not taken.
  const rowNote = (row: string) =>
    hint?.row === row ? (
      <p role="status" className="ps-small ps-row-note">
        {hint.text}
      </p>
    ) : null;
  const pushOn = flip.push ?? !!settings?.push_on;
  const paused = flip.paused ?? !!settings?.paused;
  const planLine = !plan.active
    ? "Check your payment method in Billing."
    : plan.canceling
      ? "Ends " + plan.renewal
      : "Renews " + plan.renewal;
  return (
    <>
      {editing && (
        <SumBanner
          figures={plural(kept.models.length, "card") + " × " + plural(shops.length, "retailer")}
          note={kept.routes.map((k) => routeLabel[k]).join(" · ")}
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
                aria-label="Graphics card Phone Push alerts"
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
            <p className="ps-small">Turn on the switch to receive graphics card alerts on connected devices.</p>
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
            id="cards"
            group={DASHBOARD_GROUP}
            icon={<BoxIcon />}
            title="Cards"
            badge={<Count n={kept.models.length} />}
            summary={kept.models.length ? kept.models.map((m) => label(m)).join(" · ") : "None selected"}
            defaultOpen={false}
          >
            <Products r={rules} set={edit} keep />
            {rowNote("cards")}
          </Section>
          <Section
            id="price"
            group={DASHBOARD_GROUP}
            icon={<TagIcon />}
            title="Price limits"
            summary={caps.length ? caps.join(" · ") : "Pick a card first"}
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
            <Retailers r={rules} set={edit} heading={false} />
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
            <AlertTypes r={rules} set={edit} heading={false} />
            {rowNote("types")}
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

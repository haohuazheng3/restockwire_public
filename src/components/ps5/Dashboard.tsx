"use client";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Icon, SetupLink } from "./Bits";
import { AlertTypes, Products, Retailers, Stores, offeredSellers, optionError } from "./Choices";
import { PriceLimit } from "./Price";
import { type Plan, planName, shopNames, routeLabel, label, localRoute, psAccount } from "@/lib/ps5/catalog";
import { defaults, maxPlaces, type Rules, type Nearby, standardOnly, chosenMethods } from "@/lib/ps5/rules";
import { capLabel } from "@/lib/ps5/limits";
import { describeError, forget, post } from "@/lib/ps5/client";
import { PhonePushSetup } from "@/components/push/PhonePushSetup";
import { usePush } from "@/components/push/usePush";
import { Count, Section, openSection } from "@/components/alerts/Section";
import { BellIcon, BoxIcon, CardIcon, ShopIcon, StoreIcon, TagIcon, TruckIcon } from "@/components/account/icons";
import { DraftState, Pill, SaveBar, SumBanner } from "@/components/account/DashKit";
import { DASHBOARD_GROUP } from "@/lib/dashboard";
import { track } from "@/lib/track";

// My PS5 alerts: one accordion of folded rows, each about one thing (the owner, 2027-01-01: the layout of the
// other dashboard, row by row). Nothing opens a dialog. The rows edit one shared draft of the rules; the save
// bar shows while the draft differs from what is saved, so two rows can change and be saved once.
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

export function Dashboard(props: Props) {
  const { plan, settings, paid, local, publicKey, email } = props;
  const router = useRouter();
  const [waiting, setWaiting] = useState(!!(paid && !plan?.active));
  const [message, note] = useState(""),
    [error, fail] = useState(""),
    [pending, busy] = useState("");
  const [action, ask] = useState<Change>();
  // Upgrade mode: a Standard member adding nearby stores. The draft then carries the local options.
  const [up, setUp] = useState(false);
  // The picks the last save sent: until the page comes back with them, the draft is not "unsaved".
  const [sent, setSent] = useState("");
  // Counts the times the draft started again, so the price boxes drop what was typed.
  const [round, turn] = useState(0);
  const [rules, change] = useState<Rules>(settings?.rules ?? defaults(["disc"]));
  const [nearby, stores] = useState<Nearby[] | null>(null);
  const [editorError, warn] = useState("");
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
  // What is saved changed (a save came back, or another tab saved): the draft starts again from it.
  const baseKey = base ? keyOf(base) : "";
  const [seen, see] = useState(baseKey);
  if (seen !== baseKey) {
    see(baseKey);
    if (base) change(base);
    setUp(false);
    turn(round + 1);
  }
  const usd = plan?.usd;
  const push = usePush(publicKey, "ps5");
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
  async function submit(event: string, fields: object = {}, success = "Updated") {
    if (pending) return;
    busy(event);
    clearMessage();
    const saving = event === "save" || event === "upgrade";
    try {
      const result = await post({ action: event, ...fields });
      if (result.url) {
        location.assign(result.url);
        return;
      }
      if (saving && "rules" in fields) {
        change(fields.rules as Rules);
        setSent(keyOf(fields.rules as Rules));
      }
      note(success);
      ask(undefined);
      router.refresh();
    } catch (e) {
      if (saving) warn(describeError(e));
      else fail(describeError(e));
    } finally {
      busy("");
    }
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
  const upgrading = up && usd === 5;
  const standard = usd === 5 && !up;
  const verifying = !standard && rules.stores.length > 0 && nearby === null;
  const dirty = !!base && keyOf(rules) !== keyOf(base) && keyOf(rules) !== sent;
  const edit = (r: Rules) => {
    change(r);
    warn("");
  };
  function discard() {
    clearMessage();
    if (!base || upgrading || base.zip !== rules.zip || base.miles !== rules.miles) stores(null);
    change(base ?? defaults(["disc"]));
    setUp(false);
    turn(round + 1);
  }
  // A Standard member adds nearby stores: the draft takes the local options, and saving it is the upgrade.
  function upgrade() {
    clearMessage();
    stores(null);
    change({
      ...rules,
      shops: [...new Set([...rules.shops, "costco" as const])],
      routes: [...rules.routes.filter((k) => k !== "in-store"), "in-store"],
    });
    setUp(true);
    openSection("stores");
  }
  function save() {
    const r = standard ? standardOnly(rules) : chosenMethods(rules);
    const error = optionError(r, nearby, !standard);
    if (error) {
      warn(error);
      return;
    }
    void submit(upgrading ? "upgrade" : "save", { rules: r }, upgrading ? "Plus is active." : "Alerts saved.");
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
  const editing = plan.active && !!base;
  const shops = offeredSellers(rules).filter((s) => rules.shops.includes(s));
  const caps = [...new Set(rules.models.map((m) => capLabel(rules.caps[m])))];
  const places = rules.stores.map(
    (k) => nearby?.find((s) => s.key === k)?.label ?? local[base?.stores.indexOf(k) ?? -1] ?? "Store",
  );
  const planLine = !plan.active
    ? "Check your payment method in Billing."
    : plan.canceling
      ? "Ends " + plan.renewal
      : plan.next
        ? "Standard starts " + plan.renewal + " at $5/month."
        : "Renews " + plan.renewal;
  const bar = editing && (dirty || upgrading);
  return (
    <>
      {editing && (
        <SumBanner
          figures={plural(rules.models.length, "console") + " × " + plural(shops.length, "retailer")}
          note={
            rules.routes.map((k) => routeLabel[k]).join(" · ") +
            (rules.stores.length ? " · " + plural(rules.stores.length, "store") : "")
          }
          state={<DraftState dirty={dirty} paused={!!settings?.paused} />}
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
              {settings.paused && <Pill tone="warn">Paused</Pill>}
              <Pill tone="ok">Email on</Pill>
              <Pill tone={settings.push_on ? "ok" : "mute"}>{settings.push_on ? "Push on" : "Push off"}</Pill>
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
            {(push.status === "on" || settings.push_on) && (
              <button
                type="button"
                role="switch"
                aria-label="PS5 Phone Push alerts"
                className="ps-switch"
                disabled={!!pending}
                aria-checked={settings.push_on}
                onClick={() => submit("notify", { channel: "push", enabled: !settings.push_on })}
              >
                <span />
              </button>
            )}
          </div>
          <div className="ps-row">
            <div className="ps-copy">
              <b>{settings.paused ? "Alerts paused" : "Alerts on"}</b>
              {settings.paused && <small>Your subscription still renews unless canceled.</small>}
            </div>
            <button
              className="ps-link"
              disabled={!!pending}
              onClick={() => submit("notify", { channel: "pause", enabled: !settings.paused })}
            >
              {settings.paused ? "Resume alerts" : "Pause alerts"}
            </button>
          </div>
          {push.status === "on" && !settings.push_on && (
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
            badge={<Count n={rules.models.length} />}
            summary={rules.models.length ? rules.models.map((m) => label(m)).join(" · ") : "None selected"}
            defaultOpen={false}
          >
            <Products r={rules} set={edit} />
          </Section>
          <Section
            id="price"
            group={DASHBOARD_GROUP}
            icon={<TagIcon />}
            title="Price limits"
            summary={caps.length ? caps.join(" · ") : "Pick a console first"}
            defaultOpen={false}
          >
            <PriceLimit key={round} r={rules} set={edit} />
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
          </Section>
          <Section
            id="types"
            group={DASHBOARD_GROUP}
            icon={<TruckIcon />}
            title="Alert types"
            badge={<Count n={rules.routes.length} />}
            summary={rules.routes.length ? rules.routes.map((k) => routeLabel[k]).join(" · ") : "None selected"}
            defaultOpen={false}
          >
            <AlertTypes r={rules} set={edit} standard={standard} heading={false} />
          </Section>
          <Section
            id="stores"
            group={DASHBOARD_GROUP}
            icon={<StoreIcon />}
            title="Nearby stores"
            badge={standard ? undefined : <Count n={rules.stores.length} />}
            status={standard ? <Pill tone="accent">Plus</Pill> : undefined}
            summary={
              standard
                ? "Pickup and in-store alerts"
                : rules.stores.length
                  ? places.join(" · ") + " · " + rules.miles + " mi around " + rules.zip
                  : "Up to " + maxPlaces + " stores"
            }
            defaultOpen={false}
          >
            {standard ? (
              <div className="ps-buttons" style={{ marginTop: 0 }}>
                <button disabled={!!pending} className="btn btn-ghost btn-sm" onClick={upgrade}>
                  Upgrade to Plus
                </button>
                <span className="ps-small">Plus · $8/month</span>
              </div>
            ) : (
              <>
                {upgrading && <AlertTypes r={rules} set={edit} />}
                {rules.routes.some(localRoute) ? (
                  <Stores r={rules} set={edit} near={nearby} setNear={stores} canRemove={false} heading={upgrading} />
                ) : (
                  <div className="ps-buttons" style={{ marginTop: 0 }}>
                    <button type="button" className="ps-link" onClick={() => openSection("types")}>
                      Choose pickup or in-store
                    </button>
                  </div>
                )}
              </>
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
              <button disabled={!!pending} className="btn btn-ghost btn-sm" onClick={upgrade}>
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
      <SaveBar
        show={bar}
        label={
          pending
            ? "Saving…"
            : verifying
              ? "Checking stores…"
              : upgrading
                ? "Upgrade and pay difference"
                : "Save alerts"
        }
        busy={!!pending}
        disabled={!rules.models.length || verifying}
        message={
          editorError ||
          (upgrading
            ? "Plus starts now. Stripe charges the prorated difference today, then $8/month from " + plan.renewal + "."
            : undefined)
        }
        bad={!!editorError}
        onSave={save}
        onDiscard={discard}
      />
      {(message || error || (pending && !bar)) && (
        <div
          className={"ps-notice" + (error ? " ps-error" : "")}
          role="status"
          style={bar ? { bottom: 132 } : undefined}
        >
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

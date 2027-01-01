"use client";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Icon, CardImage, SetupLink } from "./Bits";
import { Sheet } from "./Dialog";
import { Choices, Products, optionError } from "./Choices";
import { type PriceEdits, invalidPrice } from "./Price";
import { type Plan, planName, prices, sellers, shopNames, routeLabel, label, gpuAccount } from "@/lib/gpu/catalog";
import { defaults, normalizeRules, type Rules } from "@/lib/gpu/rules";
import { capLabel } from "@/lib/gpu/limits";
import { describeError, forget, post } from "@/lib/gpu/client";
import { PhonePushSetup } from "@/components/push/PhonePushSetup";
import { usePush } from "@/components/push/usePush";
import { track } from "@/lib/track";

// My graphics card alerts: the PS5 dashboard with cards in it. One plan, online retailers only, so there are no
// stores and no plan changes. Email is always on and has no switch; Phone Push is the optional extra.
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
export function Dashboard(props: Props) {
  const { plan, settings, paid, publicKey, email } = props;
  const router = useRouter();
  const [waiting, setWaiting] = useState(!!(paid && !plan?.active));
  const [message, note] = useState(""),
    [error, fail] = useState(""),
    [pending, busy] = useState("");
  const [action, ask] = useState<Change>();
  const [editor, edit] = useState<"models" | "options">();
  const [rules, change] = useState<Rules>(settings?.rules ?? defaults(["5090"]));
  const [edits, setEdits] = useState<PriceEdits>({});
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
  const push = usePush(publicKey, "gpu");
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
  async function submit(event: string, fields: object = {}, success = "Updated") {
    if (pending) return;
    busy(event);
    clearMessage();
    try {
      const result = await post({ action: event, ...fields });
      if (result.url) {
        location.assign(result.url);
        return;
      }
      note(success);
      edit(undefined);
      ask(undefined);
      router.refresh();
    } catch (e) {
      if (editor) warn(describeError(e));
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
  function open(section: NonNullable<typeof editor>) {
    clearMessage();
    setEdits({});
    change(base ?? defaults(["5090"]));
    edit(section);
  }
  const choosing = editor === "models";
  function save() {
    if (choosing) {
      edit("options");
      return;
    }
    const problem = invalidPrice(rules.models, edits) ? "Correct or clear the highlighted prices." : optionError(rules);
    if (problem) {
      warn(problem);
      return;
    }
    void submit("save", { rules: normalizeRules(rules) }, "Alerts saved.");
  }
  const confirmations: Record<Change, [string, string, string]> = {
    cancel: [
      "Cancel graphics card alerts?",
      "Keep access through " + plan.renewal + ". You won’t be charged for the next month.",
      "Cancel subscription",
    ],
    resume: ["Resume renewal?", "Your next renewal is $" + plan.usd + " on " + plan.renewal + ".", "Resume renewal"],
  };
  return (
    <>
      {plan.active && base && (
        <section className="ps-panel">
          <div className="ps-between">
            <h2>Cards</h2>
            <button className="ps-link" onClick={() => open("models")}>
              <Icon name="edit" size={15} /> Edit
            </button>
          </div>
          {base.models.map((m) => (
            <div className="ps-saved" key={m}>
              <CardImage model={m} />
              <div>
                <b>{label(m)}</b>
                <p className="ps-small">Price limit · {capLabel(base.caps[m])}</p>
              </div>
            </div>
          ))}
          <div className="ps-row">
            <div className="ps-copy">
              <b>{base.routes.map((r) => routeLabel[r]).join(" · ")}</b>
              <small>
                {sellers
                  .filter((s) => base.shops.includes(s))
                  .map((s) => shopNames[s])
                  .join(", ")}
              </small>
            </div>
            <button className="ps-link" onClick={() => open("options")}>
              Options
            </button>
          </div>
          {settings?.paused && (
            <p className="ps-error">Alerts are paused. Your subscription still renews unless canceled.</p>
          )}
        </section>
      )}
      {settings && plan.active && (
        <section id="notifications" className="ps-panel">
          <div className="ps-between">
            <h2>Notifications</h2>
            <button
              className="ps-link"
              disabled={!!pending}
              onClick={() => submit("notify", { channel: "pause", enabled: !settings.paused })}
            >
              {settings.paused ? "Resume alerts" : "Pause alerts"}
            </button>
          </div>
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
                aria-label="Graphics card Phone Push alerts"
                className="ps-switch"
                disabled={!!pending}
                aria-checked={settings.push_on}
                onClick={() => submit("notify", { channel: "push", enabled: !settings.push_on })}
              >
                <span />
              </button>
            )}
          </div>
          {push.status === "on" && !settings.push_on && (
            <p className="ps-small">Turn on the switch to receive graphics card alerts on connected devices.</p>
          )}
          {(push.error || push.notice) && (
            <p role="status" className="ps-small">
              {push.error || push.notice}
            </p>
          )}
        </section>
      )}
      <section className="ps-panel">
        <div className="ps-between">
          <h2>
            {planName(plan.usd)} · ${plan.usd}/month
          </h2>
          <button className="ps-link" disabled={!!pending} onClick={() => submit("portal")}>
            Billing
          </button>
        </div>
        <p>
          {!plan.active
            ? "Check your payment method in Billing."
            : plan.canceling
              ? "Ends " + plan.renewal
              : "Renews " + plan.renewal}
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
      </section>
      {(message || error || pending) && !editor && (
        <div className={"ps-notice" + (error ? " ps-error" : "")} role="status">
          {error || message || "Saving…"}
          {error && (
            <button className="ps-icon-btn" type="button" aria-label="Dismiss" onClick={clearMessage}>
              <Icon name="cross" size={17} />
            </button>
          )}
        </div>
      )}
      {editor && (
        <Sheet
          title={choosing ? "Choose cards" : "Alert options"}
          eyebrow="MY GRAPHICS CARD ALERTS"
          section={editor}
          close={() => {
            if (!pending) edit(undefined);
          }}
          back={editor === "options" ? () => edit("models") : undefined}
          footer={
            <>
              {editorError && (
                <p role="alert" className="ps-error">
                  {editorError}
                </p>
              )}
              <button
                type="button"
                className="btn btn-primary w-full"
                onClick={save}
                disabled={!rules.models.length || !!pending}
              >
                {pending ? "Saving…" : choosing ? "Continue" : "Save alerts"}
              </button>
            </>
          }
        >
          {choosing ? (
            <Products r={rules} set={change} />
          ) : (
            <Choices
              r={rules}
              set={(r) => {
                change(r);
                warn("");
              }}
              edits={edits}
              onEdits={setEdits}
            />
          )}
        </Sheet>
      )}
    </>
  );
}

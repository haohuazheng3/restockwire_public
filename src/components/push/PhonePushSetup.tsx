"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { detectPlatform, inAppBrowser, isStandalone, promptToInstall } from "@/lib/push/client";
import { browserFromUA, type Browser, type Platform } from "@/lib/push/platform";
import { track } from "@/lib/track";
import type { PushState } from "./usePush";
import {
  AndroidPermissionMock, AppIcon, ChromeMenuMock, DesktopInstallMock, DesktopPermissionMock,
  Hl, HomeScreenMock, IosPermissionMock, Screen, ShareSheetMock,
} from "./Mocks";

const devices = { ios: "iPhone / iPad", android: "Android", desktop: "Computer" };
type Device = keyof typeof devices;
type Start = "install" | "external" | "blocked" | "permission" | "unsupported";
type Guide = { device: Device; browser: Browser; start: Start };
type Step = { title: string; hint: string; art: ReactNode };

function deviceFor(platform: Platform): Device {
  return platform === "unknown" ? "desktop" : platform;
}

// Before checkout the button installs only. It must not create a subscription,
// request notification permission or interfere with the selected products.
export function PhonePushSetup({ push }: { push?: PushState }) {
  const [guide, showGuide] = useState<Guide | null>(null);
  const [installing, setInstalling] = useState(false);
  const standalone = push?.standalone && push.status === "ready";
  const hidden = push && ["checking", "needs-signin", "on"].includes(push.status);
  const busy = installing || push?.busy;

  async function setup() {
    const device = deviceFor(detectPlatform());
    const browser = browserFromUA(navigator.userAgent);
    const open = (start: Start) => showGuide({ device, browser, start });
    const app = isStandalone();
    if (!app && inAppBrowser()) return open("external");
    if (push?.status === "denied") return open("blocked");
    if (push?.status === "unsupported" && (app || device === "ios")) return open("unsupported");
    if (app) {
      if (push?.status === "ready" && push.signedIn) return push.turnOn();
      return open("permission");
    }
    if (device !== "ios") {
      setInstalling(true);
      const choice = await promptToInstall();
      setInstalling(false);
      if (choice === "accepted") {
        track("pwa_installed");
        return open("permission");
      }
    }
    open("install");
  }

  return (
    <>
      {!hidden && (
        <button
          type="button"
          className="btn btn-sm btn-primary shrink-0"
          aria-haspopup={standalone ? undefined : "dialog"}
          disabled={busy}
          onClick={setup}
        >
          {busy ? "Connecting…" : standalone ? "Turn on push" : push?.status === "denied" ? "Settings" : "Setup"}
        </button>
      )}
      {!hidden && guide && <SetupGuide guide={guide} push={push} dismiss={() => showGuide(null)} />}
    </>
  );
}

function SetupGuide({ guide, push, dismiss }: { guide: Guide; push?: PushState; dismiss: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [device, choose] = useState(guide.device);
  const [index, go] = useState(0);
  const local = device === guide.device;
  const start = local ? guide.start : "install";
  const steps = phonePushSteps(device, start, local ? guide.browser : "other", !!push);
  const step = steps[index];
  const last = index === steps.length - 1;
  const enable = local && push?.signedIn && push.status === "ready" && device !== "ios"
    && (start === "install" || start === "permission");
  // On an iPhone the steps happen outside this dialog and nothing is on yet when it closes: "Done" read as finished
  // (FlowGlance 2026-12-30: one member went through the steps seven times and pressed Done each time).
  const closes = device === "ios" && steps.length > 1 ? "Close" : "Done";

  useEffect(() => {
    const dialog = ref.current!;
    const root = document.documentElement;
    const locked = root.classList.contains("dialog-open");
    root.classList.add("dialog-open");
    dialog.showModal();
    return () => {
      dialog.close();
      if (!locked) root.classList.remove("dialog-open");
    };
  }, []);

  function close() {
    ref.current?.close();
    dismiss();
  }
  function allow() {
    if (!enable || push.busy) return;
    close();
    void push.turnOn();
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={title}
      className="alert-dialog sm:!w-[26rem]"
      onCancel={close}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div className="space-y-2 px-4 pb-4 pt-2 min-[360px]:space-y-3 sm:space-y-4 sm:px-6 sm:pb-6 sm:pt-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id={title} className="display text-xl font-semibold">Phone Push</h2>
          <button type="button" className="-me-2 grid size-11 place-items-center text-ink-2" aria-label="Close" onClick={close}>
            <span className="rounded-full bg-ink/5 p-1.5">
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-5">
                <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
              </svg>
            </span>
          </button>
        </div>
        <div role="group" aria-label="Device" className="flex rounded-xl bg-[var(--fill-1)] p-1">
          {(Object.keys(devices) as Device[]).map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={device === key}
              onClick={() => { if (key !== device) { choose(key); go(0); } }}
              className="min-h-10 flex-auto rounded-lg px-1 text-xs font-medium text-ink-2 aria-pressed:bg-pane-solid aria-pressed:text-ink aria-pressed:shadow-sm min-[360px]:text-sm"
            >
              {devices[key]}
            </button>
          ))}
        </div>
        <div className="rounded-2xl bg-linear-to-br from-accent/10 to-accent/5 p-3 sm:p-5 motion-reduce:[&_.mock-hl]:before:animate-none" aria-hidden="true">
          {step.art}
        </div>
        <div aria-live="polite" aria-atomic="true" className="space-y-1.5 text-center">
          {steps.length > 1 && (
            <div className="flex items-center justify-center gap-2 text-xs font-medium tabular-nums text-ink-2">
              <span className="sr-only">Step </span>{index + 1} of {steps.length}
              <span className="flex gap-1" aria-hidden="true">
                {steps.map(({title}, i) => <span key={title} className={"h-1 w-4 rounded-full " + (i <= index ? "bg-accent" : "bg-ink/10")} />)}
              </span>
            </div>
          )}
          <h3 className="text-lg font-semibold leading-tight tracking-tight">{step.title}</h3>
          <p className="text-sm leading-5 text-ink-2">{step.hint}</p>
        </div>
        <div className="flex gap-2">
          {index > 0 && <button type="button" className="btn btn-ghost" onClick={() => go(index - 1)}>Back</button>}
          <button
            type="button"
            className="btn btn-primary flex-1"
            onClick={!last ? () => go(index + 1) : enable ? allow : close}
            disabled={!!(last && enable && push.busy)}
          >
            {!last ? "Next" : enable ? "Turn on push" : closes}
          </button>
        </div>
        {enable && !last && (
          <button type="button" className="min-h-10 w-full text-sm font-medium text-accent" disabled={push.busy} onClick={allow}>
            Turn on push without installing
          </button>
        )}
      </div>
    </dialog>
  );
}

export function phonePushSteps(device: Device, start: Start, browser: Browser, account: boolean): Step[] {
  const ios = device === "ios";
  const desktop = device === "desktop";
  const browserName = ios ? "Safari" : "Chrome";
  if (start === "blocked") return [{
    title: "Allow notifications",
    hint: ios ? "In Settings, open Notifications → RestockWire. Allow notifications, then reopen the app."
      : "Allow notifications for restockwire.com in site settings and on your device. Then reopen this page.",
    art: <SettingsMock ios={ios} />,
  }];
  if (start === "unsupported") return [{
    title: "Push unavailable",
    hint: ios ? "Use iOS or iPadOS 16.4 or later, or choose email alerts." : "Try an updated browser or choose email alerts.",
    art: <SiteMock browser={browserName} />,
  }];
  const steps: Step[] = [];
  if (start !== "permission") {
    if (start === "external" || (ios && browser !== "safari" && browser !== "other")
        || (device === "android" && !["chrome", "other"].includes(browser))) {
      steps.push({
        title: "Open in " + browserName,
        hint: "Use the browser menu or open restockwire.com in " + browserName + ".",
        art: <SiteMock browser={browserName} />,
      });
    }
    if (ios) {
      steps.push(
        { title: "Tap Share in Safari", hint: "Open the Page Menu or More (•••), or tap Share directly.", art: <ShareMenu /> },
        { title: "Tap Add to Home Screen", hint: "Scroll down the share sheet. Not listed? Open this page in Safari first.", art: <ShareSheetMock /> },
        { title: "Tap Add", hint: "Keep Open as Web App on if shown.", art: <AddAppMock ios /> },
      );
    } else if (desktop) {
      steps.push(browser === "safari"
        ? { title: "Add to Dock", hint: "In Safari on Mac, choose File → Add to Dock, then Add.", art: <DockMenu /> }
        : { title: "Install from the address bar", hint: "In Chrome or Edge, select the install icon, then Install. Push also works in a supported browser.", art: <DesktopInstallMock /> });
    } else {
      steps.push(
        { title: "Open Chrome’s menu", hint: "Tap More (⋮) beside the address bar.", art: <ChromeMenuMock /> },
        { title: "Choose Install and create shortcut", hint: "Some versions show Add to Home screen or Install app.", art: <AndroidMenu /> },
        { title: "Tap Install", hint: "Confirm to add RestockWire to your apps.", art: <AddAppMock /> },
      );
    }
    if (!desktop) steps.push({
      title: "Open RestockWire",
      hint: account ? "Tap the new icon, sign in and choose Pokémon." : "Finish checkout here first. Then open the new icon and sign in.",
      art: <HomeScreenMock />,
    });
  }
  steps.push({
    title: "Allow Phone Push",
    hint: account
      ? ios ? "From the Home Screen app, go to Pokémon → Phone Push. Tap Turn on push, then Allow."
        : "Select Turn on push, then Allow when prompted."
      : "After checkout, open Pokémon → Phone Push. Turn on push and choose Allow.",
    art: ios ? <IosPermissionMock /> : desktop ? <DesktopPermissionMock /> : <AndroidPermissionMock />,
  });
  return steps;
}

function SiteMock({ browser }: { browser: string }) {
  return (
    <Screen>
      <div className="flex h-full flex-col items-center justify-center gap-4">
        <AppIcon />
        <span className="text-sm font-semibold">{browser}</span>
        <div className="mock-url w-4/5"><Hl>restockwire.com</Hl></div>
      </div>
    </Screen>
  );
}

function ShareMenu() {
  return (
    <Screen>
      <div className="mock-fill">
        <div className="mock-skel w-3/4" />
        <div className="mock-skel w-1/2" />
      </div>
      <div className="mx-3 mb-3 rounded-2xl border border-line bg-pane-solid p-2.5 shadow-md">
        <div className="mock-row mock-row-hl rounded-lg">
          <span className="text-sm font-semibold">Share</span>
          <Hl>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-5 text-accent">
              <path d="M12 3v12M8 7l4-4 4 4M5 10v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9" />
            </svg>
          </Hl>
        </div>
        <div className="mock-skel mt-3 w-1/2" />
      </div>
      <div className="mx-3 mb-3 flex items-center gap-3">
        <div className="mock-url flex-1">
          <svg className="me-auto size-4 text-accent" fill="none" stroke="currentColor" strokeWidth="1.7" viewBox="0 0 20 20">
            <rect x="2" y="2" width="16" height="9" rx="2" /><path d="M2 14h16M2 18h16" />
          </svg>
          <span className="me-auto">restockwire.com</span>
        </div>
        <span className="rounded-full bg-ink/10 px-2 py-2 text-accent">•••</span>
      </div>
    </Screen>
  );
}

function AndroidMenu() {
  return (
    <Screen>
      <div className="mock-menu !w-[88%]">
        <div className="mock-row">Downloads</div>
        <div className="mock-row">Bookmarks</div>
        <div className="mock-row mock-row-hl">
          <span>Install and create shortcut</span>
          <Hl><span className="text-base leading-none text-accent">＋</span></Hl>
        </div>
        <div className="mock-row">Desktop site</div>
        <div className="mock-row">Settings</div>
      </div>
    </Screen>
  );
}

function Toggle() {
  return (
    <span className="flex h-5 w-9 justify-end rounded-full bg-[#34c759] p-0.5">
      <span className="size-4 rounded-full bg-white shadow-sm" />
    </span>
  );
}

function AddAppMock({ ios = false }: { ios?: boolean }) {
  return (
    <Screen>
      <div className="mock-sheet mock-sheet-tall !top-6">
        <div className="mock-dialog-bar">
          <span>Cancel</span>
          <span className="font-semibold">{ios ? "Add to Home Screen" : "Install app"}</span>
          <Hl><span className="font-semibold text-accent">{ios ? "Add" : "Install"}</span></Hl>
        </div>
        <div className="mock-add-row">
          <AppIcon size={36} />
          <div><div className="font-semibold">RestockWire</div><div className="text-ink-2">restockwire.com</div></div>
        </div>
        {ios && <div className="mock-row mx-2 rounded-xl bg-ink/5">Open as Web App<Toggle /></div>}
      </div>
    </Screen>
  );
}

function DockMenu() {
  return (
    <Screen className="mock-wide">
      <div className="mock-chrome-bar font-semibold">Safari <span className="text-accent">File</span> Edit View</div>
      <div className="mock-popover">
        <div className="mock-row">New Tab</div>
        <div className="mock-row">Open File…</div>
        <div className="mock-row mock-row-hl">Add to Dock… <AppIcon size={16} /></div>
      </div>
    </Screen>
  );
}

function SettingsMock({ ios }: { ios: boolean }) {
  return (
    <Screen>
      <div className="m-auto w-11/12 rounded-xl border border-line bg-pane-solid p-2 shadow-sm">
        <div className="mock-add-row">
          <AppIcon size={30} />
          <span className="font-semibold">{ios ? "RestockWire" : "restockwire.com"}</span>
        </div>
        <div className="mock-row rounded-xl bg-ink/5">Notifications<Hl><Toggle /></Hl></div>
      </div>
    </Screen>
  );
}

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhonePushSetup, SetupGuide, phonePushSteps } from "@/components/push/PhonePushSetup";
import { OPEN_TIMES, opensPushRow } from "@/components/push/useOpenPushInApp";
import { promptToInstall } from "@/lib/push/client";
import type { PushState } from "@/components/push/usePush";

afterEach(() => vi.unstubAllGlobals());

describe("Phone Push setup", () => {
  it("gives visitors an install button before checkout without opening a prompt or sending a notification", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const html = renderToStaticMarkup(createElement(PhonePushSetup));
    expect(html).toContain("Setup");
    expect(html).toContain('type="button"');
    expect(html).not.toContain("<dialog");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps a ready Home Screen app one tap from permission and skips setup when already subscribed", () => {
    const render = (status: PushState["status"]) => renderToStaticMarkup(
      createElement(PhonePushSetup, { push: { standalone: true, status } as PushState }),
    );
    expect(render("ready")).toContain("Turn on push");
    expect(render("denied")).toContain("Settings");
    for (const status of ["checking", "on", "needs-signin"] as const) expect(render(status)).toBe("");
  });

  it("uses illustrated steps for iOS, Android and computers", () => {
    const ios = phonePushSteps("ios", "install", "safari", true);
    const android = phonePushSteps("android", "install", "chrome", true);
    const pc = phonePushSteps("desktop", "install", "edge", false);
    expect(ios.map((s) => s.title)).toEqual([
      "Tap Share in Safari", "Tap Add to Home Screen", "Tap Add", "Open RestockWire", "Allow Phone Push",
    ]);
    expect(ios[2].hint).toContain("Open as Web App");
    // No "Add to Home Screen" in the sheet means the page is open inside another app's browser.
    expect(ios[1].hint).toContain("Open this page in Safari first");
    expect(android[1].title).toContain("Install and create shortcut");
    expect(android[1].hint).toContain("Add to Home screen");
    expect(pc[0].title).toContain("address bar");
    expect(pc.at(-1)?.hint).toContain("After checkout");
    for (const step of [...ios, ...android, ...pc]) {
      expect(renderToStaticMarkup(step.art)).toContain('aria-hidden="true"');
    }
  });

  it("lists every iPhone step on one screen, and keeps one step per screen where the last button turns push on", () => {
    const guide = (device: "ios" | "android", start: "install" | "blocked") => renderToStaticMarkup(
      createElement(SetupGuide, { guide: { device, browser: device === "ios" ? "safari" : "chrome", start }, dismiss: () => {} }),
    );
    const ios = guide("ios", "install");
    for (const title of ["Tap Share in Safari", "Tap Add to Home Screen", "Tap Add", "Open RestockWire", "Allow Phone Push"])
      expect(ios).toContain(title);
    expect(ios).toContain("push turns on in the Home Screen app");
    expect(ios).not.toContain(">Next<");
    expect(ios).toContain(">Close<");
    const android = guide("android", "install");
    expect(android).toContain(">Next<");
    expect(android).not.toContain("Tap Install");
    // A single step (blocked, unsupported) keeps its picture.
    expect(guide("ios", "blocked")).not.toContain("<ol");
  });

  it("words the steps for every section, not for Pokémon alone", () => {
    for (const device of ["ios", "android", "desktop"] as const)
      for (const account of [true, false])
        for (const step of phonePushSteps(device, "install", device === "ios" ? "safari" : "chrome", account))
          expect(step.hint, step.title).not.toContain("Pokémon");
    expect(phonePushSteps("ios", "install", "safari", true).at(-1)?.hint).toContain("open Notifications");
    expect(phonePushSteps("ios", "install", "safari", true)[3].hint).toContain("same email");
  });

  it("opens the Notifications row in the Home Screen app while push is off, three visits at most", () => {
    const app = { standalone: true, status: "ready", offHere: false } as const;
    expect(opensPushRow(app, 0)).toBe(true);
    expect(opensPushRow(app, OPEN_TIMES - 1)).toBe(true);
    expect(opensPushRow(app, OPEN_TIMES)).toBe(false);
    expect(opensPushRow({ ...app, standalone: false }, 0)).toBe(false); // a browser tab: the row stays folded
    expect(opensPushRow({ ...app, offHere: true }, 0)).toBe(false); // turned off here on purpose
    for (const status of ["checking", "on", "denied", "needs-install", "needs-signin"] as const)
      expect(opensPushRow({ ...app, status }, 0), status).toBe(false);
  });

  it("helps with embedded browsers, macOS, blocked permission and existing installations", () => {
    expect(phonePushSteps("ios", "external", "other", true)[0].title).toBe("Open in Safari");
    expect(phonePushSteps("android", "external", "chrome", false)[0].title).toBe("Open in Chrome");
    expect(phonePushSteps("desktop", "install", "safari", true)[0].title).toBe("Add to Dock");
    expect(phonePushSteps("ios", "blocked", "safari", true)[0].hint).toContain("Settings");
    expect(phonePushSteps("android", "permission", "chrome", true)).toHaveLength(1);
    expect(phonePushSteps("ios", "unsupported", "safari", true)[0].hint).toContain("16.4");
  });
});

describe("native app installation", () => {
  it.each(["accepted", "dismissed"])("uses a captured event once, directly in the click, on %s", async (outcome) => {
    const prompt = vi.fn(async () => {});
    vi.stubGlobal("window", { __pcInstallPrompt: { prompt, userChoice: Promise.resolve({ outcome }) }, dispatchEvent: vi.fn() });
    const result = promptToInstall();
    expect(prompt).toHaveBeenCalledOnce();
    expect(window.__pcInstallPrompt).toBeNull();
    expect(await promptToInstall()).toBe("unavailable");
    expect(await result).toBe(outcome);
    expect(prompt).toHaveBeenCalledOnce();
  });
  it("falls back on an expired event and preserves a fresh prompt arriving during a pending choice", async () => {
    const next = { prompt: vi.fn() };
    const prompt = () => {
      Object.assign(window, { __pcInstallPrompt: next });
      throw new Error("expired");
    };
    vi.stubGlobal("window", { __pcInstallPrompt: { prompt }, dispatchEvent: vi.fn() });
    expect(await promptToInstall()).toBe("unavailable");
    expect(window.__pcInstallPrompt).toBe(next);
    expect(next.prompt).not.toHaveBeenCalled();
  });
});

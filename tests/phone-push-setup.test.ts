import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PhonePushSetup, phonePushSteps } from "@/components/push/PhonePushSetup";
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

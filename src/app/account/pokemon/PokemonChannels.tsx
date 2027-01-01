"use client";

import { useState } from "react";
import { PhonePushSetup } from "@/components/push/PhonePushSetup";
import { IOS_TEST_DELAY_SEC, usePush } from "@/components/push/usePush";
import type { DeviceSummary } from "@/lib/devices";

const icons = {
  bell: "M18 9a6 6 0 1 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8M10 20a2.3 2.3 0 0 0 4 0",
  mail: "M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm-1 2 8 6 8-6",
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 10h18M8 3v4m8-4v4m-7 8 2 2 4-4",
};

function ChannelIcon({ name }: { name: keyof typeof icons }) {
  return (
    <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent">
      <svg
        viewBox="0 0 24 24"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={icons[name]} />
      </svg>
    </span>
  );
}

export function PokemonChannels({
  email,
  devices,
  publicKey,
}: {
  email: string;
  devices: DeviceSummary;
  publicKey: string;
}) {
  const p = usePush(publicKey, "pokemon");
  const [busy, setBusy] = useState<"test" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const on = p.status === "on";
  const ios = p.platform === "ios";
  // Email is on for every member and has no switch (owner, 2026-12-29); what is left to ask for is the test.
  async function send(action: "test") {
    if (busy) return;
    setBusy(action);
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/pokemon/notifications", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const result = await response.json();
      if (!response.ok || result.ok !== true) {
        setError(result.error || "Refresh and try again.");
      } else {
        setNotice("Test sent. Check your inbox or spam.");
      }
    } catch {
      setError("Couldn’t confirm. Refresh to check.");
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="divide-y divide-line text-sm">
      <div className="space-y-2 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <ChannelIcon name="bell" />
          <h3 className="me-auto font-semibold">Phone Push</h3>
          {on && <span className="rounded-full bg-ok/10 px-2.5 py-1 text-xs font-medium text-ok">On this device</span>}
          <PhonePushSetup push={p} />
        </div>
        <div className="space-y-2 text-[13px] leading-5 text-ink-2 sm:ps-10">
          {p.status === "checking" && <p>Checking this device…</p>}
          {!on && !p.offHere && devices.active > 0 && <p>Push active · {devices.label ?? devices.active}</p>}
          {p.status === "needs-signin" && <p>Sign in again to enable Phone Push.</p>}
          {p.status === "needs-install" && devices.active === 0 && (
            <p>On iPhone, push turns on in the Home Screen app. Setup shows the steps.</p>
          )}
          {on && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button type="button" className="btn btn-sm btn-ghost" disabled={p.busy} onClick={p.sendTest}>
                {p.busy ? "Sending…" : "Send test notification"}
              </button>
              {!p.notice && !p.error && (
                <p>{ios ? "Lock this phone. Test in " + IOS_TEST_DELAY_SEC + " seconds." : "This device only."}</p>
              )}
            </div>
          )}
          {p.notice && <p role="status">{p.notice}</p>}
          {p.error && (
            <p role="alert" className="text-bad">
              {p.error}
            </p>
          )}
        </div>
      </div>

      <div className="py-2">
        <div className="flex items-center gap-2.5">
          <ChannelIcon name="mail" />
          <h3 className="me-auto font-semibold">Email alerts</h3>
          <span className="rounded-full bg-ok/10 px-2.5 py-1 text-xs font-medium text-ok">On</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-1 text-[13px] text-ink-2 sm:ps-10">
          <p className="min-w-0 [overflow-wrap:anywhere]">{email || "Add an email to your account."}</p>
          {email && (
            <button
              type="button"
              className="py-1 font-medium text-accent hover:underline"
              disabled={!!busy}
              onClick={() => send("test")}
            >
              {busy === "test" ? "Sending…" : "Send test email"}
            </button>
          )}
        </div>
      </div>

      <div className="py-2">
        <a href="#pokemon-preferences" className="flex min-h-11 items-center gap-2.5 font-medium text-accent hover:underline">
          <ChannelIcon name="calendar" /> Alert types &amp; retailers <span aria-hidden="true">↓</span>
        </a>
      </div>
      <div className="py-2 text-xs leading-5 text-ink-3">
        {notice && (
          <p role="status" className="mt-1 text-sm text-ok">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-1 text-sm text-bad">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

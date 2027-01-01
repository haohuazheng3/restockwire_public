"use client";
export type Reply = { error?: string; ok?: boolean; url?: string; member?: boolean; active?: boolean };
/** `keepalive`: the request is finished even if the page is left meanwhile (a dashboard pick being saved). */
export async function post(input: object, part = "", signal?: AbortSignal, keepalive = false): Promise<Reply> {
  const r = await fetch("/api/gold" + part, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(input),
    signal: signal ?? AbortSignal.timeout(25000),
    ...(keepalive ? { keepalive } : {}),
  });
  const response = await r.json().catch(() => null);
  if (!r.ok || !response) throw new Error(response?.error || "Please try again.");
  return response;
}
export const setupResume = "/gold?setup=resume";
export const draftKey = "rw:gold:setup:v1";
export function forget() {
  try {
    sessionStorage.removeItem(draftKey);
  } catch {}
}
export function describeError(e: unknown) {
  return e instanceof Error && e.name === "Error" && e.message.length < 160
    ? e.message
    : "Couldn\u2019t connect. Please try again.";
}

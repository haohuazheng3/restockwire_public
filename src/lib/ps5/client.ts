"use client";
import { type Nearby } from "./rules";
export type Reply = {
  error?: string;
  ok?: boolean;
  url?: string;
  member?: boolean;
  active?: boolean;
  stores?: Nearby[];
};
export async function post(input: object, part = "", signal?: AbortSignal): Promise<Reply> {
  const r = await fetch("/api/ps5" + part, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(input),
    signal: signal ?? AbortSignal.timeout(25000),
  });
  const response = await r.json().catch(() => null);
  if (!r.ok || !response) throw new Error(response?.error || "Please try again.");
  return response;
}
export const setupResume = "/ps5?setup=resume";
export const draftKey = "rw:ps5:setup:v1";
export function forget() {
  try {
    sessionStorage.removeItem(draftKey);
  } catch {}
}
export function describeError(e: unknown) {
  return e instanceof Error && e.name === "Error" && e.message.length < 160
    ? e.message
    : "Couldn’t connect. Please try again.";
}

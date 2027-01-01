"use client";
import { useState } from "react";
export function ContactForm() {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  return (
    <form className="grid gap-4" onSubmit={async (e) => {
      e.preventDefault(); setState("busy");
      const f = new FormData(e.currentTarget);
      const res = await fetch("/api/contact", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.fromEntries(f)) });
      setState(res.ok ? "done" : "error");
    }}>
      <input className="input" name="email" type="email" autoComplete="email" aria-label="Email" placeholder="Email" required />
      <input className="input" name="subject" placeholder="Subject (optional)" aria-label="Subject" />
      <textarea className="input min-h-32" name="message" placeholder="Message" aria-label="Message" required minLength={5} />
      <input type="text" name="website" className="hidden" tabIndex={-1} autoComplete="off" />
      <button className="btn btn-primary min-h-12 w-full sm:w-fit" aria-live="polite" disabled={state === "busy" || state === "done"}>{state === "busy" ? <span className="spinner" /> : null}{state === "done" ? "Message sent" : "Send message"}</button>
      {state === "error" && <p className="text-sm text-bad">Couldn’t send. Try again or use email below.</p>}
    </form>
  );
}

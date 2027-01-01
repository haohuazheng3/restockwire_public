import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Resend } from "resend";

// The deployment supplies a separate fingerprint from the site's owner
// mailbox. An incident, retailer response or member row cannot select a recipient.
function approvedMailbox() {
  const dir = process.env.CREDENTIALS_DIRECTORY;
  const to = process.env.COSTCO_OPERATOR;
  if (!dir || !to || !/^[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(to)) return;
  try {
    const expected = readFileSync(join(dir, "pokemon-owner.sha256"), "utf8").trim();
    if (createHash("sha256").update(to.toLowerCase()).digest("hex") === expected) return to;
  } catch {
    // Leave the incident in the private outbox. No fallback recipient or push.
  }
}

export async function sendOperatorNote(topic: string, message: string) {
  const to = approvedMailbox();
  const { RESEND_API_KEY: key, ALERTS_FROM: from } = process.env;
  if (!to || !key || !from) throw new Error("unverified operator channel");
  const result = await new Resend(key).emails.send(
    {
      to,
      from,
      subject: "RestockWire · Costco " + topic.split("-").slice(0, 2).join(" "),
      text: message,
    },
    { idempotencyKey: "rw-costco/" + topic, signal: AbortSignal.timeout(10000) },
  );
  if (!result.data?.id) throw new Error("operator notification failed");
}

/**
 * "Alerts by email" on the dashboard (owner 2026-12-02: a member can switch the email copy of their restock alerts on
 * themselves, shown as an extra they can add, never as something held back). What is sent when is decided in
 * stock/notify.ts (`emailToo`): with no phone or tablet taking pushes every alert goes by email anyway, and a member
 * with `users.email_with_push` gets the email as well as the push. This file says which of those the dashboard shows,
 * and saves the member's choice.
 */
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { logOps } from "@/lib/ops";
import { hasMobileDevice } from "@/lib/push/platform";

/**
 * What the email part of the dashboard's alert card says:
 *  - "only": no device takes notifications, so email is how the alerts arrive (not the member's to switch off);
 *  - "computer": only computers take them, so every alert also goes by email (same rule, same lock);
 *  - "on" / "off": a phone or tablet takes them, and the email copy is the member's choice.
 * `active` are the account's devices that still receive pushes (push_subscriptions without disabled_at).
 */
export type EmailAlertState = "only" | "computer" | "on" | "off";

export function emailAlertState(active: { platform: string }[], emailWithPush: boolean): EmailAlertState {
  if (active.length === 0) return "only";
  if (!hasMobileDevice(active)) return "computer";
  return emailWithPush ? "on" : "off";
}

/**
 * Saves the member's choice. False when the account row does not exist. A change leaves one line in ops_log (how many
 * members use the switch, and an answer when someone asks why their inbox filled up); saving the same value again
 * leaves none.
 */
export async function setEmailAlerts(userId: string, on: boolean): Promise<boolean> {
  const r = await db().execute(sql`
    update users u set email_with_push = ${on}
      from (select id, email_with_push as was from users where id = ${userId} for update) o
     where u.id = o.id
 returning o.was as was`);
  const row = r.rows[0] as { was: boolean } | undefined;
  if (!row) return false;
  if (row.was !== on) await logOps("web", "info", `email alerts turned ${on ? "on" : "off"} by the member`, { userId }).catch(() => undefined);
  return true;
}

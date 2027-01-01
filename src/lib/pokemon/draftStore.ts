import { sql } from "drizzle-orm";
import { db } from "../db";
import { parseSelection, selectionUrl } from "./draft";
import { areaOnly, type Area } from "./local";
import type { SetupState } from "./setup";

export async function readPokemonDraft(uid: string) {
  const { rows } = await db().execute<{ selection: string; nearby: Area | null }>(
    sql`select selection,nearby from pokemon_setup_drafts where user_id=${uid}`,
  );
  const state = parseSelection(rows[0]?.selection, true);
  if (state?.local) {
    const nearby = areaOnly(rows[0]?.nearby);
    return nearby ? { ...state, nearby } : { ...state, step: 2 as const };
  }
  return state;
}

export async function savePokemonDraft(uid: string, state: SetupState) {
  const selection = selectionUrl(state);
  const parsed = parseSelection(selection);
  if (!parsed) return false;
  const area = parsed.local ? areaOnly(state.nearby) : null;
  if (parsed.local && !area) return false;
  return db().transaction(async (tx) => {
    // Serialize against payment activation. A late reply cannot change paid alerts.
    await tx.execute(sql`select id from users where id=${uid} for update`);
    const saved = await tx.execute(sql`insert into pokemon_setup_drafts(user_id,selection,nearby)
      select ${uid},${selection},${area ? JSON.stringify(area) : null}::jsonb where not exists (
        select 1 from pokemon_subscriptions where user_id=${uid} and status not in ('canceled','incomplete_expired')
      )
      on conflict (user_id) do update set selection=excluded.selection,nearby=excluded.nearby,updated_at=now()
      returning user_id`);
    return saved.rows.length > 0;
  });
}

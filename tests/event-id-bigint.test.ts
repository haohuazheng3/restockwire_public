import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// This site's own availability events take ids from 5e9 up (migrations 0015/0016), past the int4 limit
// (2,147,483,647). quiet_phone_mail.event_id was once created as integer and every insert for such an event
// failed (2026-11-27, fixed by migration 0024): every column that holds an event id must be bigint.
describe("event id columns", () => {
  it("are bigint in the schema", () => {
    const src = readFileSync(join(process.cwd(), "src", "lib", "db", "schema.ts"), "utf8");
    const cols = [...src.matchAll(/(\w+)\("([a-z_]*event_id)"/g)];
    expect(cols.length).toBeGreaterThan(0);
    for (const [, type, name] of cols) expect(`${name}: ${type}`).toBe(`${name}: bigint`);
  });
});

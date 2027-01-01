import type { VendorRow } from "../src/lib/pokemon/signals";

// An ambiguous batch is never resolved by its final row. The same rule applies
// to availability, preorders and invitations.
export function uniqueOffers(rows: VendorRow[]) {
  const indexed = new Map<string, VendorRow | undefined>();
  for (const row of rows) {
    if (!row || (typeof row.id !== "string" && !Number.isSafeInteger(row.id))) continue;
    const id = String(row.id);
    indexed.set(id, indexed.has(id) ? undefined : row);
  }
  return indexed;
}

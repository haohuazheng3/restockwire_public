import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { listings } from "@/lib/pokemon/catalog";

const execute = vi.fn();
const push = vi.fn();
const mail = vi.fn();
const resolveEventJob = vi.fn();
vi.mock("@/lib/db", () => ({ db: () => ({ execute }) }));
vi.mock("@/lib/pokemon/eventStore", () => ({ resolveEventJob }));
vi.mock("@/lib/push/server", () => ({ enabledSubscriptionsForUser: async () => [{ id: 1 }], sendPushToRows: push }));
vi.mock("resend", () => ({ Resend: class { emails = { send: mail }; } }));
const { dispatchPokemon } = await import("@/lib/pokemon/delivery");

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "local-mock");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://restockwire.com");
  vi.stubEnv("ALERTS_FROM", "RestockWire <alerts@restockwire.com>");
  mail.mockReset().mockResolvedValue({ data: { id: "test" } });
  push.mockReset().mockResolvedValue({ sent: 1 });
  execute.mockReset();
});
afterEach(() => { vi.unstubAllEnvs(); });

it.each([
  { store: "amazon", preorder: false, tip: true },
  { store: "amazon", preorder: true, tip: false },
  { store: "target", preorder: false, tip: false },
])("seller guidance for $store preorder=$preorder", async ({ store, preorder, tip }) => {
  const listing = listings.find((l) => l.store === store)!;
  const job = { id: "1", user_id: "a", listing: listing.key, warehouse_id: null, event_id: preorder ? "event" : null };
  const offer = { email: "member@example.com", appeared: new Date(), price: 4437 };
  for (const channel of ["email", "push"] as const) {
    execute.mockResolvedValueOnce({ rows: [job] });
    if (preorder) {
      resolveEventJob.mockResolvedValueOnce({
        ...offer, phase: "open",
        event: { listing: listing.key, url: listing.url, kind: "preorder", price: offer.price, startsAt: null, endsAt: null },
      });
    } else execute.mockResolvedValueOnce({ rows: [offer] });
    execute.mockResolvedValueOnce({ rows: [] });
    await dispatchPokemon(channel);
  }
  expect(push).toHaveBeenCalledTimes(1);
  expect(mail).toHaveBeenCalledTimes(1);
  const notification = push.mock.calls[0][1];
  const email = mail.mock.calls[0][0];
  expect(notification.url).toContain(listing.key);
  expect(email.text).toContain(listing.url);
  for (const copy of [notification.body, email.text, email.html]) {
    expect(copy).toContain("$44.37");
    expect(copy.includes("Sold by Amazon.com")).toBe(tip);
    expect(copy.includes("Other Sellers")).toBe(tip);
    if (!preorder) expect(copy).toContain("Available online");
  }
});

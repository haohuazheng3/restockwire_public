import { beforeEach, describe, expect, it, vi } from "vitest";
import { healthJournal, poolRefused, retryAt } from "../poller/pokemonHealth";
import { vendorProblem } from "@/lib/pokemon/signals";
import { testPayload } from "@/lib/push/payload";
import { listings } from "@/lib/pokemon/catalog";

const { ensureUser, rateLimit, membership, setPokemonEmail, setPokemonEvents, sendPokemonTestEmail } = vi.hoisted(() => ({
  ensureUser: vi.fn(), rateLimit: vi.fn(), membership: vi.fn(), setPokemonEmail: vi.fn(), setPokemonEvents: vi.fn(), sendPokemonTestEmail: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ ensureUser }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit }));
vi.mock("@/lib/pokemon/store", () => ({ membership, setPokemonEmail, setPokemonEvents }));
vi.mock("@/lib/pokemon/email", () => ({ sendPokemonTestEmail }));
import { POST } from "@/app/api/pokemon/notifications/route";

const site = "https://restockwire.com";
const post = (body: object, origin = site) => POST(new Request(site + "/api/pokemon/notifications", {
  method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
}));
const email = "person@example.com";
const test = { action: "test" };
const enable = { action: "email", enabled: true };
describe("Pokémon mail consent", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    ensureUser.mockResolvedValue({ id: "viewer", email });
    rateLimit.mockResolvedValue(true);
    membership.mockResolvedValue({ limit: 2, emailEnabled: true });
  });
  it("requires an active plan for event opt-in but not for opt-out, independently of email", async () => {
    const events = { action: "events", enabled: true };
    ensureUser.mockResolvedValue({ id: "viewer", email: "" });
    expect((await post(events)).status).toBe(200);
    expect(setPokemonEvents).toHaveBeenCalledWith("viewer", true);
    membership.mockResolvedValue({ limit: 0 });
    expect((await post(events)).status).toBe(403);
    expect((await post({ ...events, enabled: false })).status).toBe(200);
    expect(setPokemonEvents).toHaveBeenCalledWith("viewer", false);
    expect((await post({ ...events, enabled: "false" })).status).toBe(400);
    expect((await post({ ...events, userId: "other" })).status).toBe(400);
    expect(setPokemonEvents).toHaveBeenCalledTimes(2);
    expect(setPokemonEmail).not.toHaveBeenCalled();
    expect(sendPokemonTestEmail).not.toHaveBeenCalled();
  });
  it("only writes Pokémon settings for the signed-in account", async () => {
    expect((await post(enable)).status).toBe(200);
    expect(setPokemonEmail).toHaveBeenCalledWith("viewer", true);
    expect(sendPokemonTestEmail).not.toHaveBeenCalled();
  });
  it("answers a lapsed member's old email switch, and leaves email on", async () => {
    membership.mockResolvedValue({ limit: 0, emailEnabled: true });
    expect((await post(enable)).status).toBe(403);
    expect((await post(test)).status).toBe(403);
    // Email has no off (owner, 2026-12-29): the request is answered, and email stays on.
    expect((await post({ ...enable, enabled: false })).status).toBe(200);
    expect(setPokemonEmail).toHaveBeenCalledWith("viewer", true);
    expect(setPokemonEmail).not.toHaveBeenCalledWith("viewer", false);
    expect(sendPokemonTestEmail).not.toHaveBeenCalled();
  });
  it("rejects cross-site, forged recipients and unsigned requests", async () => {
    expect((await post(test, "https://other.example")).status).toBe(403);
    expect((await post({ ...test, to: "bad@example.com" })).status).toBe(400);
    ensureUser.mockResolvedValue(null);
    expect((await post(test)).status).toBe(401);
    expect(sendPokemonTestEmail).not.toHaveBeenCalled();
  });
  it("only tests after opt-in and enforces the hourly cap", async () => {
    membership.mockResolvedValueOnce({ limit: 2, emailEnabled: false });
    expect((await post(test)).status).toBe(409);
    rateLimit.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await post(test)).status).toBe(429);
    expect(rateLimit).toHaveBeenCalledWith("pokemon-test:viewer", 3, 3600000);
    expect(sendPokemonTestEmail).not.toHaveBeenCalled();
    expect((await post(test)).status).toBe(200);
    expect(sendPokemonTestEmail).toHaveBeenCalledWith(email, expect.any(String));
  });
  it("never exposes a provider failure to the browser", async () => {
    sendPokemonTestEmail.mockRejectedValue(new Error("provider private message"));
    const response = await post(test);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("provider private message");
  });
});

describe("Pokémon private poll diagnostics", () => {
  it("respects vendor retry hints, backs off on transient errors and never retries ambiguous commits", () => {
    const now = Date.UTC(2026, 11, 19);
    expect(retryAt(502, null, 1, now)).toBe(now + 5000);
    expect(retryAt(503, null, 2, now)).toBe(now + 10000);
    expect(retryAt(503, null, 7, now)).toBe(now + 20000);
    expect(retryAt(401, null, 1, now)).toBe(now + 60000);
    expect(retryAt(429, "90", 1, now)).toBe(now + 90000);
    expect(retryAt(503, new Date(now + 87000).toUTCString(), 8, now)).toBe(now + 87000);
    expect(poolRefused({ cause: { code: "53300" } })).toBe(true);
    expect(poolRefused({ code: "ECONNRESET" })).toBe(false);
  });
  it("recognizes unusable samples without exposing raw error messages", () => {
    const l = listings[0];
    const row = { id: l.sku, status: "ok", fetchedAt: new Date(0).toISOString() };
    expect(vendorProblem(l, undefined, 0, 0)).toBe("missing");
    expect(vendorProblem(l, { ...row, status: "private provider text" }, 0, 0)).toBe("item_error");
    expect(vendorProblem(l, row, 0, 25000)).toBe("timestamp");
    expect(vendorProblem(l, row, 0, 10)).toBe("title");
    const logger = vi.fn();
    const log = healthJournal(logger);
    for (const t of [0, 5000, 300000]) log(l.store, "title", [l.sku], t);
    expect(logger).toHaveBeenCalledTimes(2);
  });
});

it("returns only Pokémon tests to Pokémon alert settings", () => {
  expect(testPayload({ pokemon: true }).url).toBe("/account/pokemon#pokemon-notifications");
  expect(testPayload().url).toBe("/account?from=push");
});

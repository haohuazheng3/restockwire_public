import { beforeEach, describe, expect, it, vi } from "vitest";
import { endpointHash } from "@/lib/push/policy";
import { POST } from "@/app/api/push/test/route";

const mocks = vi.hoisted(() => ({ read: vi.fn(), send: vi.fn(), limit: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  ensureUser: async () => ({ id: "owner" }),
  userById: async () => ({ locale: "en" }),
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: mocks.limit }));
vi.mock("@/lib/push/server", () => ({
  enabledSubscriptionsForUser: mocks.read, sendPushToRows: mocks.send, pushConfigured: () => true,
}));

const phone = { id: "new", endpoint: "https://example.test/apns/this-install", platform: "ios", standalone: true };
const old = { ...phone, id: "old", endpoint: "https://example.test/apns/past-install" };
const input = { testFor: "pokemon", device: endpointHash(phone.endpoint) };
const request = (body: unknown) => POST(new Request("https://restockwire.com/api/push/test", {
  method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
}));
beforeEach(() => {
  vi.clearAllMocks();
  mocks.limit.mockResolvedValue(true);
  mocks.read.mockResolvedValue([old, phone]);
  mocks.send.mockResolvedValue({ sent: 1, disabled: 0, errors: [] });
});
describe("Pokémon Phone Push tests", () => {
  it("delivers to one installation even when multiple iOS apps have identical labels", async () => {
    const result = await request(input);
    expect(await result.json()).toMatchObject({ sent: 1, failed: 0 });
    expect(mocks.read).toHaveBeenCalledWith("owner");
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send).toHaveBeenCalledWith([phone], expect.objectContaining({
      kind: "test", tag: "pk-test", title: expect.stringContaining("Pokémon"),
      url: "/account/pokemon#pokemon-notifications",
    }), expect.anything());
  });
  it("does not broadcast if an installation is missing, stale, ambiguous or not owned", async () => {
    for (const body of [null, { testFor: "pokemon" }, { device: input.device }, { testFor: "unknown" }]) {
      expect((await request(body)).status).toBe(400);
    }
    mocks.read.mockResolvedValueOnce([old]).mockResolvedValueOnce([phone, { ...phone, id: "second" }]);
    expect((await request(input)).status).toBe(409);
    expect((await request(input)).status).toBe(409);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("blocks a repeated submission for the same installation", async () => {
    mocks.limit.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect((await request(input)).status).toBe(429);
    expect(mocks.limit).toHaveBeenLastCalledWith("pk-push-test:owner:new", 1, 5000);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("preserves the separate all-devices action for pickup", async () => {
    expect(await (await request({ delaySec: 0 })).json()).toMatchObject({ sent: 2 });
    expect(mocks.send.mock.calls.map(([, p]) => p.url)).toEqual(["/account?from=push", "/account?from=push"]);
  });
});

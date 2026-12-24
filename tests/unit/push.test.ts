import { it, expect, vi } from "vitest";
import { deliver, type Delivery } from "@/lib/push-server";
import webpush from "web-push";
vi.mock("web-push", () => ({ default: { setVapidDetails: vi.fn(), sendNotification: vi.fn() } }));
const job = {
  endpoint: "https://fcm.googleapis.com/fake",
  title: "Test",
  auth: "unused",
  p256dh: "unused",
  reminder: "stable-id",
} as Delivery;
it.each([
  [404, "gone"],
  [410, "gone"],
  [429, "retry"],
  [503, "retry"],
  [400, "dead"],
] as const)("handles provider status %i", async (statusCode, outcome) => {
  vi.stubEnv("NEXT_PUBLIC_VAPID_KEY", "test");
  vi.stubEnv("VAPID_PRIVATE_KEY", "test");
  vi.mocked(webpush.sendNotification).mockRejectedValueOnce({ statusCode });
  expect(await deliver(job)).toBe(outcome);
  vi.unstubAllEnvs();
});
it("uses the same browser notification tag on retry", async () => {
  vi.stubEnv("NEXT_PUBLIC_VAPID_KEY", "test");
  vi.stubEnv("VAPID_PRIVATE_KEY", "test");
  expect(await deliver(job)).toBe("sent");
  expect(webpush.sendNotification).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.stringContaining('"tag":"stable-id"'),
    expect.anything(),
  );
  vi.unstubAllEnvs();
});

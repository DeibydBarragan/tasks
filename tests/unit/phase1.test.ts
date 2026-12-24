import { expect, it, vi, afterEach } from "vitest";
import { GET } from "@/app/api/cron/reminders/route";
import { collectPages } from "@/lib/task-page";
import { adminClient } from "@/lib/push-server";
vi.mock("@/lib/push-server", () => ({ adminClient: vi.fn(), deliver: vi.fn() }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
it.each(["missing", "query", "agent", "wrong", "unset"])("rejects %s before admin access", async (kind) => {
  vi.stubEnv("CRON_SECRET", kind === "unset" ? "" : "local");
  const req = new Request("http://localhost/" + (kind === "query" ? "?secret=local" : ""), {
    headers:
      kind === "agent"
        ? { "user-agent": "vercel-cron/1" }
        : kind === "wrong"
          ? { authorization: "Bearer other" }
          : {},
  });
  expect((await GET(req)).status).toBe(401);
  expect(adminClient).not.toHaveBeenCalled();
});
it.each([0, 500, 501, 2505])("reads %i rows with a reduced server cap", async (total) => {
  const ids = Array.from({ length: total }, (_, i) => i);
  const result = await collectPages(async (cursor) => {
    const start = Number(cursor?.[0] ?? 0);
    return { items: ids.slice(start, start + 13), cursor: [start + 13], total };
  });
  expect(result).toEqual(ids);
});
it("rejects an incomplete page", async () => {
  await expect(collectPages(async () => ({ items: [], cursor: null, total: 1 }))).rejects.toThrow();
});

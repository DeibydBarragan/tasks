import { beforeEach, expect, it, vi } from "vitest";
import { deleteTask, clearCompleted, createTask, moveOrChainTask } from "@/actions/tasks";
import { deleteList } from "@/actions/lists";
import { stopFocus } from "@/actions/focus";
import { GET as download } from "@/app/api/export/route";
import { revalidatePath } from "next/cache";
const { db, query } = vi.hoisted(() => {
  const query = {
    delete: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(),
    single: vi.fn(),
  };
  return {
    query,
    db: {
      auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) },
      rpc: vi.fn(),
      from: () => query,
    },
  };
});
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => db }));
vi.mock("@/lib/i18n/server", () => ({ getLang: async () => "es" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
const failure = { error: { message: "database unavailable", code: "08006" }, data: null };
beforeEach(() => {
  vi.clearAllMocks();
  query.delete.mockReturnThis();
  query.select.mockReturnThis();
  query.eq.mockReturnThis();
  db.rpc.mockResolvedValue(failure);
  query.maybeSingle.mockResolvedValue(failure);
});
it("never revalidates failed mutations", async () => {
  const fd = new FormData();
  fd.set("title", "A");
  fd.set("reminders", JSON.stringify([{ id: null, at: "2099-01-01T00:00:00Z" }]));
  const results = await Promise.all([
    createTask(fd),
    deleteTask("missing"),
    clearCompleted(),
    deleteList("missing"),
    stopFocus("late", 1),
    moveOrChainTask({ sourceTaskId: "x", targetTaskId: "y", position: "after" }),
  ]);
  for (const result of results)
    expect(result).toMatchObject({ ok: false, error: "saveFail", affected: 0, traceId: expect.any(String) });
  expect(revalidatePath).not.toHaveBeenCalled();
});
it("rejects a truncated stream and attempts cleanup", async () => {
  db.rpc.mockResolvedValueOnce({ data: { token: "ticket", parts: 2 } });
  query.single.mockResolvedValueOnce({ data: { content: '{"tasks":[' } }).mockResolvedValueOnce(failure);
  const response = await download();
  await expect(response.text()).rejects.toThrow("Incomplete snapshot");
  expect(query.delete).toHaveBeenCalledOnce();
});

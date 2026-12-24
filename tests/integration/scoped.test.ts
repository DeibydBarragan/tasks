import { advanceFocus, startFocus, getActiveFocusInternal } from "@/actions/focus";
import { account, admin } from "../local";
import { it, expect, vi } from "vitest";
import { loadMatrix, loadPage, taskOptions } from "@/actions/pages";
import { setTaskStatus, setTodayChecklistItem } from "@/actions/tasks";
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
let a: Awaited<ReturnType<typeof account>>;
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => a.db }));
it("pages quadrants independently and limits task choices to the current owner", async () => {
  a = await account();
  const b = await account();
  try {
    const list = (await a.db.from("task_lists").select().single()).data!;
    const insert = await a.db.from("tasks").insert(
      Array.from({ length: 124 }, (_, i) => ({
        title: "Card " + i,
        user_id: a.id,
        position: i,
        is_urgent: i % 2 === 0,
        is_important: i % 4 < 2,
        list_id: list.id,
      })),
    );
    expect(insert.error).toBeNull();
    await b.db.from("tasks").insert({ user_id: b.id, title: "Card 124" });
    const filters = { sort: "priority" as const, done: false };
    const matrix = await loadMatrix(filters);
    for (const page of Object.values(matrix)) {
      expect(page.items).toHaveLength(20);
      expect(page.pending).toBe(31);
      expect(page.total).toBe(31);
    }
    const remaining = await loadPage({ ...filters, quadrant: "do" }, matrix.do.cursor);
    expect(remaining.items).toHaveLength(11);
    expect(new Set([...matrix.do.items, ...remaining.items].map((t) => t.id)).size).toBe(31);
    const filtered = await loadMatrix({ ...filters, q: "Card 123", list: list.id });
    expect(filtered.eliminate.total).toBe(1);
    expect(filtered.do.total).toBe(0);
    const choices = await taskOptions(list.name, false, null);
    expect(choices.rows).toHaveLength(30);
    expect(choices.next).toBeTruthy();
    const next = await taskOptions(list.name, false, choices.next);
    expect(new Set([...choices.rows, ...next.rows].map((x) => x.id)).size).toBe(60);
    expect((await taskOptions("Card 124", true, null)).rows).toEqual([]);
    expect((await taskOptions("Card 123", true, null)).rows[0]).toMatchObject({ label: "Card 123" });
  } finally {
    for (const owner of [a, b]) await admin.auth.admin.deleteUser(owner.id);
  }
});

it("rejects stale completions and checklist writes without erasing newer changes", async () => {
  a = await account();
  try {
    const { data: row } = await a.db
      .from("tasks")
      .insert({ user_id: a.id, title: "Shared draft", checklist: [{ id: "s", text: "Step", done: false }] })
      .select()
      .single();
    const saved = await setTodayChecklistItem(row.id, "s", true, row.updated_at);
    expect(saved.ok).toBe(true);
    expect((await setTodayChecklistItem(row.id, "s", false, row.updated_at)).error).toBe("conflict");
    expect((await setTaskStatus(row.id, true, undefined, row.updated_at)).error).toBe("conflict");
    if (!saved.ok) throw Error("save");
    const done = await setTaskStatus(row.id, true, undefined, saved.data.updated_at);
    expect(done.ok).toBe(true);
    if (!done.ok) throw Error("completion");
    expect((await setTaskStatus(row.id, false, done.completedAt!, done.data.updated_at)).ok).toBe(true);
    expect((await setTaskStatus(row.id, false, done.completedAt!, done.data.updated_at)).error).toBe(
      "conflict",
    );
  } finally {
    await admin.auth.admin.deleteUser(a.id);
  }
});

it("advances only the matching session and leaves an intervening clock intact", async () => {
  a = await account();
  try {
    const { data: rows } = await a.db
      .from("tasks")
      .insert(["A", "B", "C"].map((title) => ({ title, user_id: a.id })))
      .select();
    const [first, next, third] = rows!;
    const skipped = await a.db
      .from("tasks")
      .insert({
        user_id: a.id,
        title: "Already done",
        status: "completed",
        completed_at: new Date().toISOString(),
        next_task_id: next.id,
      })
      .select()
      .single();
    expect(skipped.error).toBeNull();
    await a.db.from("tasks").update({ next_task_id: skipped.data!.id }).eq("id", first.id);
    const start = async (id: string) => {
      const fd = new FormData();
      fd.set("task_id", id);
      await startFocus(fd);
      return (await getActiveFocusInternal())!.session;
    };
    const clock = await start(first.id);
    const result = await setTaskStatus(first.id, true);
    if (!result.ok) throw Error("completion");
    const advance = () => advanceFocus(first.id, result.completedAt!, clock.id, clock.revision);
    expect(await advance()).toBe("continued");
    expect((await getActiveFocusInternal())?.session.task_id).toBe(next.id);
    await start(third.id);
    expect(await advance()).toBe("changed");
    expect((await getActiveFocusInternal())?.session.task_id).toBe(third.id);
    const last = await start(next.id);
    const final = await setTaskStatus(next.id, true);
    if (!final.ok) throw Error("completion");
    expect(await advanceFocus(next.id, final.completedAt!, last.id, last.revision)).toBe("stopped");
    expect(await getActiveFocusInternal()).toBeNull();
  } finally {
    await admin.auth.admin.deleteUser(a.id);
  }
});

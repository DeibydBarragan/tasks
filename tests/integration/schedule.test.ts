import { it, expect, vi } from "vitest";
import { account, admin } from "../local";
import { createTask, moveTodayTaskToTomorrow, moveOverdueTasksToToday } from "@/actions/tasks";
import { GET } from "@/app/api/export/route";
import { readBackup } from "@/lib/backup";

let owner: Awaited<ReturnType<typeof account>>;
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => owner.db }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getLang: async () => "es" }));
it("moves only plans and their relative reminders, keeps deadlines and restores both", async () => {
  owner = await account();
  try {
    const db = owner.db;
    expect(
      (await db.from("profiles").update({ time_zone: "America/Bogota" }).eq("id", owner.id)).error,
    ).toBeNull();
    const fd = new FormData();
    fd.set("title", "Schedule");
    fd.set("scheduled_date", "2035-04-01");
    fd.set("scheduled_time", "10:00");
    fd.set("due_date", "2035-04-03");
    fd.set("due_time", "11:00");
    fd.set(
      "reminders",
      JSON.stringify([
        { id: null, at: "2035-04-01T00:00:00Z" },
        { id: null, at: null, anchor: "schedule", minutes_before: 15 },
        { id: null, at: null, anchor: "deadline", minutes_before: 30 },
      ]),
    );
    const created = await createTask(fd);
    if (!created.ok || !created.data) throw Error(created.error);
    const task = created.data;
    const moved = await moveTodayTaskToTomorrow(task.id, "2035-04-01", task.updated_at);
    expect(moved).toMatchObject({
      ok: true,
      data: { scheduled_date: "2035-04-02", due_date: "2035-04-03", due_time: "11:00" },
    });
    expect((await moveTodayTaskToTomorrow(task.id, "2035-04-02", task.updated_at)).ok).toBe(false);
    const snapshot = readBackup(await (await GET()).json());
    expect(snapshot.reminders.map((r) => new Date(r.remind_at).toISOString()).sort()).toEqual([
      "2035-04-01T00:00:00.000Z",
      "2035-04-02T14:45:00.000Z",
      "2035-04-03T15:30:00.000Z",
    ]);
    expect((await db.rpc("restore_backup", { payload: snapshot })).error).toBeNull();
    const copy = readBackup(await (await GET()).json());
    expect(
      copy.tasks.filter((t) => t.scheduled_date === "2035-04-02" && t.due_date === "2035-04-03"),
    ).toHaveLength(2);
    expect(copy.reminders.filter((r) => r.anchor === "schedule")).toHaveLength(2);
    expect((await moveOverdueTasksToToday([task.id], "2035-04-04")).affected).toBe(1);
    expect((await db.from("tasks").select().eq("id", task.id).single()).data).toMatchObject({
      scheduled_date: "2035-04-04",
      due_date: "2035-04-03",
    });
  } finally {
    await admin.auth.admin.deleteUser(owner.id);
  }
});

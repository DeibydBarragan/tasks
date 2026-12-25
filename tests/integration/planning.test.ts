import { it, expect, vi } from "vitest";
import { account, admin } from "../local";
import { GET } from "@/app/api/export/route";
import { readBackup } from "@/lib/backup";
import { changeBlock, getPlanning, saveAvailability } from "@/actions/planning";
import { updateTask } from "@/actions/tasks";
import { loadDay } from "@/lib/planning";
let owner: Awaited<ReturnType<typeof account>>;
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => owner.db }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getLang: async () => "es" }));
it("keeps planning versioned, private and separate from deadlines and actual time", async () => {
  owner = await account();
  const other = await account();
  const day = "2035-04-02",
    end = "2035-04-08",
    db = owner.db;
  try {
    const task = (
      await db
        .from("tasks")
        .insert({ user_id: owner.id, title: "Delivery", due_date: "2035-04-06", estimated_hours: 4 })
        .select()
        .single()
    ).data!;
    expect(
      await saveAvailability({
        week_day: 0,
        hours_minutes: [0, 480, 480, 480, 480, 480, 0],
        special: day,
        override_minutes: 120,
      }),
    ).toBe(true);
    const payload = {
      task_id: task.id,
      kind: "work",
      starts_at: day + "T09:00:00Z",
      ends_at: day + "T10:00:00Z",
      all: false,
      allow_overlap: false,
    };
    expect((await other.db.rpc("change_block", { payload })).error).not.toBeNull();
    expect(await changeBlock(payload)).toBe("ok");
    expect(
      await changeBlock({ ...payload, starts_at: day + "T10:00:00Z", ends_at: day + "T11:00:00Z" }),
    ).toBe("ok");
    expect(await changeBlock(payload)).toBe("overlap");
    const plan = await getPlanning(day, end);
    expect(plan.weekStart).toBe(0);
    expect(plan.blocks).toHaveLength(2);
    expect(loadDay(plan, day)).toMatchObject({ limit: 120, minutes: 120, unallocated: 120, status: "high" });
    const id = plan.blocks[0].id;
    expect((await other.db.from("time_blocks").select().eq("id", id)).data).toEqual([]);
    expect(
      (await other.db.rpc("change_block", { payload: { id, version: 1, remove: true } })).error,
    ).not.toBeNull();
    const move = {
      ...payload,
      id,
      version: 1,
      all: true,
      starts_at: "2035-04-03T09:00:00Z",
      ends_at: "2035-04-03T10:00:00Z",
    };
    expect(await changeBlock(move)).toBe("ok");
    expect(await changeBlock(move)).toBe("conflict");
    const row = (await db.from("tasks").select().eq("id", task.id).single()).data!;
    expect(row).toMatchObject({
      due_date: "2035-04-06",
      scheduled_date: "2035-04-03",
      scheduled_time: "09:00",
    });
    expect(loadDay(await getPlanning(day, end), "2035-04-03").minutes).toBe(120);
    const fd = new FormData();
    for (const [k, v] of Object.entries({
      title: row.title,
      scheduled_date: "2035-04-04",
      scheduled_time: "09:00",
      due_date: row.due_date,
      checklist: "[]",
      version: row.updated_at,
      move_blocks: "all",
    }))
      fd.set(k, v);
    expect((await updateTask(row.id, fd)).ok).toBe(true);
    expect(loadDay(await getPlanning(day, end), "2035-04-04").minutes).toBe(120);
    const backup = readBackup(await (await GET()).json());
    expect(backup.sessions).toHaveLength(0);
    expect(backup.blocks).toHaveLength(2);
    expect((await db.rpc("restore_backup", { payload: backup })).error).toBeNull();
    const copy = await getPlanning(day, end);
    expect(copy.blocks).toHaveLength(4);
    expect(new Set(copy.blocks.map((b) => b.task_id)).size).toBe(2);
    expect(await changeBlock({ id, version: 3, remove: true })).toBe("ok");
  } finally {
    for (const a of [owner, other]) await admin.auth.admin.deleteUser(a.id);
  }
});

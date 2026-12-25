import { account } from "../local";
import { admin } from "../local";
import { it, expect, vi, beforeAll, afterAll } from "vitest";
import { readBackup } from "@/lib/backup";
import { GET } from "@/app/api/export/route";
import { POST } from "@/app/api/restore/route";
import { getTasks, getCompletedTaskDates } from "@/lib/queries";
import {
  archiveList,
  deleteTask,
  restoreTask,
  setTaskStatus,
  recoveryPage,
  emptyTrash,
  moveOrChainTask,
} from "@/actions/tasks";
import { startFocus, getFocusRange } from "@/actions/focus";

let a: Awaited<ReturnType<typeof account>>, b: typeof a;
let list: string;
let ids: string[];
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getLang: async () => "es" }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => a.db }));
beforeAll(async () => {
  a = await account();
  b = await account();
  const lists = await a.db.from("task_lists").select("id").single();
  list = lists.data!.id;
  const rows = await a.db
    .from("tasks")
    .insert(["A", "B", "C"].map((title) => ({ title, user_id: a.id, list_id: list })))
    .select("id");
  ids = rows.data!.map((x) => x.id);
});
afterAll(async () => {
  for (const u of [a, b]) if (u) await admin.auth.admin.deleteUser(u.id);
});
it("prevents cross-owner links even on a direct insert", async () => {
  const result = await b.db.from("focus_sessions").insert({ user_id: b.id, task_id: ids[0] });
  expect(result.error).toBeTruthy();
  expect((await b.db.rpc("purge_expired_tasks")).error).toBeTruthy();
  expect((await b.db.rpc("task_change", { op: "delete", args: { id: ids[0] } })).error).toBeTruthy();
  expect((await b.db.from("tasks").delete().eq("id", ids[0]).select()).data).toEqual([]);
  expect((await a.db.from("tasks").update({ user_id: b.id }).eq("id", ids[0])).error).toBeTruthy();
  expect((await b.db.from("task_events").select()).data).toEqual([]);
});
it("keeps local completion history after reopening, archiving and trashing", async () => {
  await a.db.from("profiles").update({ time_zone: "America/Bogota" }).eq("id", a.id);
  await a.db
    .from("tasks")
    .update({ status: "completed", completed_at: "2026-01-01T02:30:00Z" })
    .eq("id", ids[0]);
  expect((await setTaskStatus(ids[0], false)).ok).toBe(true);
  expect((await archiveList(list, true)).ok).toBe(true);
  expect(await getTasks()).toHaveLength(0);
  expect((await recoveryPage()).archives).toHaveLength(1);
  expect((await archiveList(list, false)).ok).toBe(true);
  for (const i of [1, 2])
    expect(
      (await moveOrChainTask({ sourceTaskId: ids[i], targetTaskId: ids[i - 1], position: "after" })).ok,
    ).toBe(true);
  const members = async () =>
    (await a.db.from("chain_items").select("task_id").order("position")).data!.map((x) => x.task_id);
  expect(await members()).toEqual(ids);
  const fd = new FormData();
  fd.set("task_id", ids[1]);
  expect((await startFocus(fd)).ok).toBe(true);
  expect((await deleteTask(ids[1])).error).toBe("activeFocus");
  expect((await deleteTask(ids[1], undefined, true)).ok).toBe(true);
  expect(await members()).toEqual([ids[0], ids[2]]);
  expect((await recoveryPage()).total).toBe(1);
  expect((await restoreTask(ids[1])).ok).toBe(true);
  expect(await members()).toEqual(ids);
  expect(await getCompletedTaskDates()).toContain("2025-12-31");
});
it("reads sessions that began before the selected interval", async () => {
  const result = await a.db.from("focus_sessions").insert({
    user_id: a.id,
    task_id: ids[0],
    started_at: "2024-01-01T04:00:00Z",
    ended_at: "2024-01-01T06:00:00Z",
    duration_seconds: 7200,
  });
  expect(result.error).toBeNull();
  const range = await getFocusRange("2024-01-01T05:00:00Z", "2024-01-02T05:00:00Z");
  expect(range).toMatchObject([{ lifetime_seconds: 7200 }]);
  expect((await b.db.rpc("task_focus_totals", { ids: [ids[0]] })).data).toEqual({});
});
it("previews, validates, imports atomically, handles retries and re-exports", async () => {
  const snapshot = readBackup(await (await GET()).json());
  const request = (body: unknown) =>
    POST(
      new Request("http://localhost/api/restore", {
        method: "POST",
        headers: { "content-type": "application/json", "x-tasks-restore": "confirm" },
        body: JSON.stringify(body),
      }),
    );
  const malformed = structuredClone(snapshot);
  malformed.tasks[0].next_task_id = malformed.tasks[0].id;
  expect((await request(malformed)).status).toBe(422);
  const badMember = structuredClone(snapshot);
  badMember.members![0].position = badMember.members![1].position;
  expect((await request(badMember)).status).toBe(422);
  const badSession = structuredClone(snapshot);
  badSession.sessions[0].duration_seconds = -1;
  expect((await request(badSession)).status).toBe(409);
  expect(await getTasks()).toHaveLength(3);
  const response = await request(snapshot);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ affected: 3, duplicate: false });
  expect(await (await request(snapshot)).json()).toMatchObject({ duplicate: true });
  const next = readBackup(await (await GET()).json());
  expect(next.tasks.map((x) => x.title).sort()).toEqual(["A", "A", "B", "B", "C", "C"]);
  expect(next.chains).toHaveLength(2);
  expect(next.events).toHaveLength(snapshot.events!.length * 2);
  expect(next.sessions).toHaveLength(snapshot.sessions.length * 2);
  expect((await deleteTask(ids[0])).ok).toBe(true);
  expect((await emptyTrash("empty")).affected).toBe(1);
  expect(await getCompletedTaskDates()).toContain("2025-12-31");
});

it("imports legacy v1 without restarting a timer or resending overdue reminders", async () => {
  const snapshot = readBackup(await (await GET()).json());
  const task = { ...snapshot.tasks[0], due_date: "2035-04-01", due_time: "12:00" };
  for (const key of ["scheduled_date", "scheduled_time", "schedule_source"] as const)
    Reflect.deleteProperty(task, key);
  const legacy = {
    app: "tasks",
    version: 1,
    exportedAt: snapshot.exportedAt,
    lists: snapshot.lists,
    tasks: [{ ...task, next_task_id: null }],
    sessions: [
      {
        id: crypto.randomUUID(),
        task_id: task.id,
        list_id: task.list_id,
        started_at: snapshot.exportedAt,
        ended_at: null,
        duration_seconds: null,
      },
    ],
    reminders: [
      { id: crypto.randomUUID(), task_id: task.id, remind_at: "2020-01-01T00:00:00Z", sent: false },
    ],
    counts: { lists: snapshot.lists.length, tasks: 1, sessions: 1, reminders: 1 },
  };
  const result = await a.db.rpc("restore_backup", { payload: readBackup(legacy) });
  expect(result.error).toBeNull();
  expect(result.data).toMatchObject({ affected: 1, duplicate: false });
  const restored = readBackup(await (await GET()).json());
  expect(restored.sessions).toHaveLength(snapshot.sessions.length);
  expect(restored.reminders).toMatchObject([{ sent: true, anchor: "absolute" }]);
  expect(restored.tasks).toContainEqual(
    expect.objectContaining({
      scheduled_date: "2035-04-01",
      scheduled_time: "12:00",
      schedule_source: "legacy_due",
    }),
  );
});

import { account, admin } from "../local";
import { expect, it, beforeAll, afterAll, vi } from "vitest";
import { Client } from "pg";
import { GET as cron } from "@/app/api/cron/reminders/route";
import { GET as download } from "@/app/api/export/route";
import { getTasks, getTaskPage, getCompletedTaskDates } from "@/lib/queries";
import {
  createTask,
  updateTask,
  deleteTask,
  setTaskStatus,
  clearCompleted,
  getTaskReminders,
  moveOrChainTask,
  updateChainMetadata,
  unchainTask,
  disconnectTasks,
} from "@/actions/tasks";
import { deleteList } from "@/actions/lists";
import { getActiveFocusInternal, startFocus, stopFocus, discardFocus } from "@/actions/focus";
import { deliver } from "@/lib/push-server";
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getLang: async () => "es" }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => a.db }));
vi.mock("@/lib/push-server", () => ({ adminClient: () => admin, deliver: vi.fn() }));
const sql = new Client({
  host: "127.0.0.1",
  port: 54322,
  user: "postgres",
  database: "postgres",
  password: "postgres",
});
let a: Awaited<ReturnType<typeof account>>, b: typeof a, ids: string[], foreign: string;
beforeAll(async () => {
  await sql.connect();
  a = await account();
  b = await account();
  await sql.query("update profiles set notify_tz='America/Bogota' where id=$1", [a.id]);
  const result = await sql.query(
    `insert into tasks(user_id,title,status,completed_at,due_date,position,created_at)
 select $1,'Item '||i,case when i>404 then 'completed' else 'pending' end,
 case when i>404 then now()-i*interval '1 day' end,case when i<=25 then current_date-5 end,i*1024,
 case when i=1 then now()-interval '10 years' else now() end from generate_series(1,2505)i returning id`,
    [a.id],
  );
  ids = result.rows.map((row) => row.id);
  foreign = (await sql.query("insert into tasks(user_id,title) values($1,'Private') returning id", [b.id]))
    .rows[0].id;
});
afterAll(async () => {
  for (const user of [a, b]) if (user) await admin.auth.admin.deleteUser(user.id);
  await sql.end();
});
it("isolates owners and preserves every ID across ties and all sorts", async () => {
  for (const sort of ["priority", "due_date", "title", "manual", "created_at"] as const) {
    const items = await getTasks({ sort });
    expect(new Set(items.map((x) => x.id))).toEqual(new Set(ids));
    expect(items).toHaveLength(2505);
  }
  expect((await getTaskPage({ q: "Item 1", done: false, sort: "due_date" }, null, 1)).items[0].id).toBe(
    ids[0],
  );
  expect((await getCompletedTaskDates()).size).toBe(2101);
  expect((await deleteTask(foreign)).ok).toBe(false);
  expect((await deleteList(crypto.randomUUID())).ok).toBe(false);
  expect((await a.db.rpc("queue_notifications")).error).toBeTruthy();
});
it("splices across pages and rolls back after a mid-operation error", async () => {
  const move = (i: number, j: number) =>
    moveOrChainTask({ sourceTaskId: ids[i], targetTaskId: ids[j], position: "after" });
  expect((await move(500, 0)).ok).toBe(true);
  expect((await move(1000, 500)).ok).toBe(true);
  const page = await getTaskPage({ sort: "manual", context: true }, null, 1);
  expect(page.context.map((t) => t.id).sort()).toEqual([ids[500], ids[1000]].sort());
  const inspect = async () =>
    (await sql.query("select * from tasks where id=any($1) order by id", [[ids[0], ids[500], ids[1000]]]))
      .rows;
  const before = await inspect();
  expect(
    (await moveOrChainTask({ sourceTaskId: ids[500], targetTaskId: foreign, position: "before" })).ok,
  ).toBe(false);
  expect(await inspect()).toEqual(before);
  expect((await a.db.from("tasks").update({ next_task_id: ids[0] }).eq("id", ids[1000])).error).toBeTruthy();
  await Promise.all([move(1, 0), move(2, 0)]).then((results) =>
    expect(results.every((x) => x.ok)).toBe(true),
  );
  expect((await getTaskPage({ sort: "manual", context: true }, null, 1)).context).toHaveLength(4);
});
it("transfers head metadata and rejects stale versions", async () => {
  const [head, second, third] = ids.slice(30, 33);
  const move = (sourceTaskId: string, targetTaskId: string) =>
    moveOrChainTask({ sourceTaskId, targetTaskId, position: "after" });
  expect((await move(second, head)).ok).toBe(true);
  expect((await move(third, second)).ok).toBe(true);
  const metadata = await updateChainMetadata(head, "Sequence", "08:15");
  if (!metadata.ok || !metadata.data) throw Error("metadata");
  expect((await unchainTask(head, metadata.data.updated_at)).ok).toBe(true);
  expect((await disconnectTasks(second, metadata.data.updated_at)).ok).toBe(false);
  expect(
    (await a.db.from("tasks").select("chain_name,chain_time,next_task_id").eq("id", second).single()).data,
  ).toEqual({ chain_name: "Sequence", chain_time: "08:15", next_task_id: third });
  expect((await disconnectTasks(second)).ok).toBe(true);
});
it("keeps sent reminders and rolls back invalid replacement, including title", async () => {
  const fd = new FormData();
  fd.set("draft_id", crypto.randomUUID());
  fd.set("title", "Draft");
  fd.set("checklist", "[]");
  const at = new Date(Date.now() + 3600000).toISOString();
  fd.set("reminders", JSON.stringify([{ id: null, at }]));
  const created = await createTask(fd);
  if (!created.ok || !created.data) throw Error(JSON.stringify(created));
  const id = created.data.id;
  expect((await createTask(fd)).ok).toBe(false);
  await sql.query("update task_reminders set sent=true where task_id=$1", [id]);
  const read = await getTaskReminders(id);
  if (!read.ok) throw Error("read");
  const reminder = read.data[0];
  fd.set("version", created.data.updated_at);
  fd.set("reminders", JSON.stringify([{ id: reminder.id, at }]));
  const saved = await updateTask(id, fd);
  if (!saved.ok || !saved.data) throw Error(JSON.stringify(saved));
  expect((await updateTask(id, fd)).ok).toBe(false);
  fd.set("version", saved.data.updated_at);
  fd.set("title", "Must roll back");
  fd.set("reminders", JSON.stringify([{ id: null, at: "2020-01-01T00:00:00Z" }]));
  expect((await updateTask(id, fd)).ok).toBe(false);
  expect((await a.db.from("tasks").select("title").eq("id", id).single()).data?.title).toBe("Draft");
  expect(await getTaskReminders(id)).toMatchObject({ data: [{ id: reminder.id, sent: true }] });
  fd.set("title", "Changed");
  fd.set(
    "reminders",
    JSON.stringify([{ id: reminder.id, at: new Date(Date.now() + 7200000).toISOString() }]),
  );
  expect((await updateTask(id, fd)).ok).toBe(true);
  const changed = await getTaskReminders(id);
  if (!changed.ok) throw Error();
  expect(changed.data).toHaveLength(1);
  expect(changed.data[0].sent).toBe(false);
  expect(changed.data[0].id).not.toBe(reminder.id);
  expect((await setTaskStatus(id, true)).ok).toBe(true);
  expect((await deleteTask(id)).ok).toBe(true);
});
it("serializes twenty starts and rejects stale stop and discard", async () => {
  const fd = new FormData();
  fd.set("task_id", ids[0]);
  const results = await Promise.all(Array.from({ length: 20 }, () => startFocus(fd)));
  expect(results.filter((r) => !r.ok)).toEqual([]);
  const first = results[0];
  if (!first.ok) throw Error();
  expect(results.filter((r) => r.affected === 1)).toHaveLength(1);
  fd.set("task_id", ids[1]);
  const second = await startFocus(fd);
  if (!second.ok) throw Error();
  expect((await getActiveFocusInternal())?.session.id).toBe(second.data.id);
  expect((await stopFocus(first.data.id, first.data.revision)).ok).toBe(false);
  expect((await discardFocus(second.data.id, 999)).ok).toBe(false);
  expect(
    (await sql.query("select id from focus_sessions where user_id=$1 and ended_at is null", [a.id])).rows,
  ).toEqual([{ id: second.data.id }]);
  expect((await stopFocus(second.data.id, second.data.revision)).ok).toBe(true);
});
it("drains 250 reminders on two devices, retries one failure and sends one daily summary per device", async () => {
  const zone = (
    await sql.query(
      "select name from pg_timezone_names where extract(hour from now() at time zone name)=10 limit 1",
    )
  ).rows[0].name;
  await sql.query("update profiles set notify_tz=$2 where id=$1", [a.id, zone]);
  await sql.query(
    "insert into push_subscriptions(user_id,endpoint,p256dh,auth) select $1,'mock'||i,'fake','fake' from generate_series(1,2)i",
    [a.id],
  );
  await sql.query(
    "insert into task_reminders(user_id,task_id,remind_at) select $1,$2,now()-i*interval '1 minute' from generate_series(1,250)i",
    [a.id, ids[0]],
  );
  vi.mocked(deliver).mockResolvedValueOnce("retry").mockResolvedValue("sent");
  const run = () =>
    cron(
      new Request("http://localhost", { headers: { authorization: "Bearer " + process.env.CRON_SECRET } }),
    );
  const runs = await Promise.all([run(), run()]);
  expect(runs.map((r) => r.status)).toEqual([200, 200]);
  const jobs = vi.mocked(deliver).mock.calls.map(([job]) => job);
  expect(new Set(jobs.map((j) => j.id)).size).toBe(502);
  expect(jobs).toHaveLength(502);
  expect(jobs.filter((j) => j.day).map((j) => j.total)).toEqual([25, 25]);
  await sql.query("update tasks_private.deliveries set available_at=now() where id=$1", [jobs[0].id]);
  await run();
  expect(deliver).toHaveBeenCalledTimes(503);
  expect(
    (await sql.query("select count(*)::int n from task_reminders where user_id=$1 and sent", [a.id])).rows[0]
      .n,
  ).toBe(250);
});
it("respects preferences and quiet hours, recovers a lease and removes an invalid device", async () => {
  const due = await sql.query(
    "insert into task_reminders(user_id,task_id,remind_at) values($1,$2,now()) returning id",
    [a.id, ids[1]],
  );
  const id = due.rows[0].id;
  await sql.query("update profiles set notify_reminders=false where id=$1", [a.id]);
  await admin.rpc("queue_notifications");
  const claim = async () => {
    const { error, data } = await admin.rpc("claim_notifications", { batch: 1 });
    if (error) throw error;
    return data;
  };
  expect(await claim()).toEqual([]);
  await sql.query(
    "update profiles set notify_reminders=true,quiet_start='09:00',quiet_end='12:00' where id=$1",
    [a.id],
  );
  await admin.rpc("queue_notifications");
  expect(await claim()).toEqual([]);
  await sql.query("update profiles set quiet_start=null,quiet_end=null where id=$1", [a.id]);
  const [first] = await claim();
  const [second] = await claim();
  expect(await claim()).toEqual([]);
  await sql.query("update tasks_private.deliveries set available_at=now() where id=$1", [first.id]);
  const [replacement] = await claim();
  expect(replacement.id).toBe(first.id);
  expect(replacement.lease).not.toBe(first.lease);
  const finish = async (job: typeof first, outcome: string) =>
    (await admin.rpc("finish_notification", { job: job.id, ticket: job.lease, outcome })).data;
  expect(await finish(first, "sent")).toBe(false);
  expect(await finish(replacement, "gone")).toBe(true);
  expect(await finish(second, "sent")).toBe(true);
  expect((await a.db.from("push_subscriptions").select("id")).data).toHaveLength(1);
  await sql.query("delete from task_reminders where id=$1", [id]);
});
it("exports an isolated snapshot without push keys and clears completed past API limits", async () => {
  const res = await download();
  const payload = await res.json();
  expect(payload.counts).toMatchObject({ tasks: 2506, lists: 1, sessions: 2, reminders: 251 });
  expect(payload.tasks.filter((t:{deleted_at:string|null})=>t.deleted_at)).toHaveLength(1);
  expect(payload.tasks.filter((t:{deleted_at:string|null})=>!t.deleted_at).map((t: { id: string }) => t.id).sort()).toEqual([...ids].sort());
  expect(JSON.stringify(payload)).not.toContain("p256dh");
  const other = await b.db.rpc("prepare_export");
  expect((await a.db.from("export_chunks").select().eq("token", other.data.token)).data).toEqual([]);
  expect((await clearCompleted()).affected).toBe(2101);
  expect((await getTaskPage({})).total).toBe(404);
  expect((await getCompletedTaskDates()).size).toBeGreaterThanOrEqual(2101);
});

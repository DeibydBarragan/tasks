import { expect, it, vi } from "vitest";
import { account, admin } from "../local";
import {
  startFocus,
  changePhase,
  reviseSession,
  stopFocus,
  discardFocus,
  getActiveFocusInternal,
  getFocusRange,
} from "@/actions/focus";
import { changeBlock, getPlanning } from "@/actions/planning";
import { GET } from "@/app/api/export/route";
import { readBackup } from "@/lib/backup";
import { focusParts } from "@/lib/time";
let owner: Awaited<ReturnType<typeof account>>;
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => owner.db }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/i18n/server", () => ({ getLang: async () => "es" }));
it("serializes pause, resume and elapsed transitions and retains the active slot", async () => {
  owner = await account();
  try {
    const fd = new FormData();
    fd.set("mode", "25/5");
    const started = await startFocus(fd);
    if (!started.ok) throw Error(started.error);
    const { id, revision } = started.data;
    expect(started.data.goal_seconds).toBe(1500);
    const pair = await Promise.all([changePhase("pause", id, revision), changePhase("pause", id, revision)]);
    expect(pair.filter((x) => x.ok)).toHaveLength(1);
    const paused = (await getActiveFocusInternal())!.session;
    expect(paused.segments?.at(-1)?.kind).toBe("pause");
    expect(paused.remaining_seconds).toBeGreaterThan(1490);
    expect((await owner.db.from("focus_sessions").insert({ user_id: owner.id })).error?.code).toBe("23505");
    expect((await changePhase("resume", id, paused.revision)).ok).toBe(true);
    const active = (await getActiveFocusInternal())!.session;
    expect((await changePhase("finish", id, active.revision)).ok).toBe(true);
    const rest = (await getActiveFocusInternal())!.session;
    expect(rest.segments?.at(-1)?.kind).toBe("break");
    expect((await changePhase("continue", id, rest.revision)).ok).toBe(true);
    const current = (await getActiveFocusInternal())!.session;
    expect((await stopFocus(id, current.revision)).ok).toBe(true);
    expect(await getActiveFocusInternal()).toBeNull();
    fd.set("mode", "countdown");
    fd.set("minutes", "10");
    const another = await startFocus(fd);
    if (!another.ok) throw Error(another.error);
    expect(another.data.goal_seconds).toBe(600);
    expect((await discardFocus(another.data.id, another.data.revision)).ok).toBe(true);
  } finally {
    await admin.auth.admin.deleteUser(owner.id);
  }
});
it("reconciles a missed break after sleep without counting idle time", async () => {
  owner = await account();
  try {
    const start = new Date(Date.now() - 3600000);
    const { data, error } = await owner.db
      .from("focus_sessions")
      .insert({
        user_id: owner.id,
        started_at: start.toISOString(),
        phase_ends: new Date(+start + 1500000).toISOString(),
        mode: "25/5",
        goal_seconds: 1500,
      })
      .select()
      .single();
    expect(error).toBeNull();
    const ret = await changePhase("tick", data!.id, data!.revision);
    if (!ret.ok) throw Error(ret.error);
    expect(ret.data.segments?.map((s) => s.kind)).toEqual(["work", "break", "ready"]);
    const closed = await stopFocus(data!.id, ret.data.revision);
    expect(closed).toMatchObject({ ok: true, data: { duration_seconds: 1500 } });
  } finally {
    await admin.auth.admin.deleteUser(owner.id);
  }
});
it("edits, splits and restores 2h work plus 10min pause with no double counting", async () => {
  owner = await account();
  const db = owner.db;
  try {
    const at = (t: string) => "2030-01-01T" + t + ":00Z";
    const row = (
      await db
        .from("focus_sessions")
        .insert({ user_id: owner.id, started_at: at("08:00"), ended_at: at("10:10"), duration_seconds: 7800 })
        .select()
        .single()
    ).data!;
    const task = (
      await db
        .from("tasks")
        .insert({ user_id: owner.id, title: "Report", estimated_hours: 2 })
        .select()
        .single()
    ).data!;
    const changes = {
      id: row.id,
      revision: row.revision,
      task_id: task.id,
      note: "Reviewed",
      segments: [
        { kind: "work", start: at("08:00"), end: at("09:00") },
        { kind: "pause", start: at("09:00"), end: at("09:10") },
        { kind: "work", start: at("09:10"), end: at("10:10") },
      ],
    };
    expect(
      (await reviseSession({ ...changes, segments: [changes.segments[0], changes.segments[0]] })).ok,
    ).toBe(false);
    const edited = await reviseSession(changes);
    if (!edited.ok) throw Error(edited.error);
    expect(edited.data.duration_seconds).toBe(7200);
    expect((await reviseSession(changes)).ok).toBe(false);
    const range = await getFocusRange(at("07:00"), at("11:00"));
    expect(
      focusParts(range as unknown as [typeof edited.data], 0, Date.parse(at("12:00")), "UTC").map(
        (r) => r.duration_seconds,
      ),
    ).toEqual([3600, 3600]);
    const snapshot = readBackup(await (await GET()).json());
    expect((await db.rpc("restore_backup", { payload: snapshot })).error).toBeNull();
    expect((await db.from("focus_sessions").select().neq("id", row.id).single()).data).toMatchObject({
      duration_seconds: 7200,
      note: "Reviewed",
    });
    expect(
      (await reviseSession({ id: row.id, revision: edited.data.revision, at: at("09:10") })).affected,
    ).toBe(2);
    expect((await db.rpc("task_focus_totals", { ids: [task.id] })).data).toEqual({ [task.id]: 7200 });
  } finally {
    await admin.auth.admin.deleteUser(owner.id);
  }
});

it("keeps a Friday alert when Monday work moves to Tuesday, survives zone changes and reports two hours", async () => {
  owner = await account();
  const db = owner.db;
  try {
    const date = "2035-04-03",
      at = (time: string) => date + "T" + time + ":00Z";
    const task = (
      await db
        .from("tasks")
        .insert({
          user_id: owner.id,
          title: "Friday",
          estimated_hours: 2,
          due_date: "2035-04-06",
          due_time: "15:00",
        })
        .select()
        .single()
    ).data!;
    const alarm = "2035-04-06T14:30:00Z";
    expect(
      (
        await db
          .from("task_reminders")
          .insert({
            user_id: owner.id,
            task_id: task.id,
            remind_at: alarm,
            anchor: "deadline",
            minutes_before: 30,
          })
      ).error,
    ).toBeNull();
    const payload = { task_id: task.id, kind: "work", all: false, allow_overlap: false };
    for (const [start, end] of [
      ["08:00", "09:00"],
      ["09:10", "10:10"],
    ]) {
      expect(
        await changeBlock({
          ...payload,
          starts_at: "2035-04-02T" + start + ":00Z",
          ends_at: "2035-04-02T" + end + ":00Z",
        }),
      ).toBe("ok");
    }
    const first = (await getPlanning("2035-04-02", date)).blocks[0];
    expect(
      await changeBlock({
        ...payload,
        id: first.id,
        version: first.version,
        all: true,
        starts_at: at("08:00"),
        ends_at: at("09:00"),
      }),
    ).toBe("ok");
    const segments = [
      { kind: "work", start: at("08:00"), end: at("09:00") },
      { kind: "pause", start: at("09:00"), end: at("09:10") },
      { kind: "work", start: at("09:10"), end: at("10:10") },
    ];
    expect(
      (
        await db
          .from("focus_sessions")
          .insert({
            user_id: owner.id,
            task_id: task.id,
            started_at: at("08:00"),
            ended_at: at("10:10"),
            duration_seconds: 7200,
            segments,
          })
      ).error,
    ).toBeNull();
    expect(
      (await db.from("profiles").update({ time_zone: "America/Bogota" }).eq("id", owner.id)).error,
    ).toBeNull();
    const plan = await getPlanning(date, date);
    expect(plan.blocks).toHaveLength(2);
    expect(plan.planned[0].allocated).toBe(120);
    const report = await getFocusRange(at("05:00"), "2035-04-04T05:00:00Z");
    expect(report).toMatchObject([{ lifetime_seconds: 7200, duration_seconds: 7200 }]);
    const copy = readBackup(await (await GET()).json());
    expect(copy.tasks[0]).toMatchObject({ due_date: "2035-04-06", scheduled_date: date });
    expect(Date.parse(copy.reminders[0].remind_at)).toBe(Date.parse(alarm));
    expect(copy.sessions[0].duration_seconds).toBe(7200);
    for (const [mode, seconds] of [
      ["50/10", 3000],
      ["estimate", 7200],
    ] as const) {
      const fd = new FormData();
      fd.set("task_id", task.id);
      fd.set("mode", mode);
      const result = await startFocus(fd);
      if (!result.ok) throw Error(result.error);
      expect(result.data.goal_seconds).toBe(seconds);
      expect((await discardFocus(result.data.id, result.data.revision)).ok).toBe(true);
    }
  } finally {
    await admin.auth.admin.deleteUser(owner.id);
  }
});

"use server";
import { workSeconds } from "@/lib/focus-timer";
import { getSessionUser } from "@/lib/queries";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { success, failure, dbFailure } from "@/lib/action-result";
import { createClient } from "@/lib/supabase/server";
import type { ActiveFocus, FocusSession } from "@/lib/types";
import type { Task } from "@/lib/types";

const FOCUS_PATHS = ["/enfoque", "/hoy", "/proximos", "/tareas", "/eisenhower", "/calendario"];

function revalidateFocus() {
  revalidatePath("/enfoque", "layout");
  for (const p of FOCUS_PATHS) revalidatePath(p);
}

export async function getActiveFocusInternal(): Promise<ActiveFocus | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from("focus_sessions")
    .select("*, tasks(*), task_lists(name, color)")
    .eq("user_id", user.id)
    .is("ended_at", null)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw Error("Focus unavailable");
  if (!data) return null;
  const row = data as FocusSession & {
    tasks: Task | null;
    task_lists: { name: string; color: string } | null;
  };
  return {
    session: {
      segments: row.segments,
      mode: row.mode,
      goal_seconds: row.goal_seconds,
      remaining_seconds: row.remaining_seconds,
      phase_ends: row.phase_ends,
      warning_minutes: row.warning_minutes,
      id: row.id,
      revision: row.revision,
      user_id: row.user_id,
      task_id: row.task_id,
      list_id: row.list_id,
      started_at: row.started_at,
      ended_at: null,
      duration_seconds: null,
      note: row.note,
      created_at: row.created_at,
    } as FocusSession,
    task: row.tasks,
    task_title: row.tasks?.title ?? null,
    list_color: row.task_lists?.color ?? null,
    list_name: row.task_lists?.name ?? null,
    elapsed_seconds: workSeconds(row),
  };
}

const uuidOrEmpty = z.string().uuid().nullable().or(z.literal(""));

function normUuid(v: string | null | ""): string | null {
  return !v ? null : v;
}

async function transition(op: string, task: string | null, expected?: string, version?: number) {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return failure("auth");
  const { data, error } = await db.rpc("focus_transition", { op, task, expected, version });
  if (error || !data?.row) return dbFailure(error);
  revalidateFocus();
  return success(data.row as FocusSession, data.affected);
}
export async function startFocus(formData: FormData) {
  const parsed = uuidOrEmpty.safeParse(String(formData.get("task_id") ?? ""));
  if (!parsed.success) return failure("saveFail");
  const options = z
    .object({
      mode: z.enum(["clock", "25/5", "50/10", "countdown", "estimate"]),
      minutes: z.number().int().min(1).max(1440),
      warning: z.number().int().min(1).max(1440),
    })
    .safeParse({
      mode: formData.get("mode") ?? "clock",
      minutes: Number(formData.get("minutes") ?? 25),
      warning: Number(formData.get("warning") ?? 120),
    });
  if (!options.success) return failure("saveFail");
  return focusCommand("start", { ...options.data, task_id: normUuid(parsed.data) });
}
export async function stopFocus(id: string, revision: number) {
  return transition("stop", null, id, revision);
}
export async function discardFocus(id: string, revision: number) {
  return transition("discard", null, id, revision);
}

const manualSchema = z.object({
  task_id: z.string().uuid().nullable().or(z.literal("")),
  started_at: z.string().datetime({ offset: true }),
  ended_at: z.string().datetime({ offset: true }),
  note: z.string().trim().max(500).nullable(),
});

export async function createManualSession(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return failure("auth");
  const parsed = manualSchema.safeParse({
    task_id: String(formData.get("task_id") ?? ""),
    started_at: String(formData.get("started_at") ?? ""),
    ended_at: String(formData.get("ended_at") ?? ""),
    note: String(formData.get("note") ?? "") || null,
  });
  if (!parsed.success) return failure("saveFail");
  const start = new Date(parsed.data.started_at).getTime();
  const end = new Date(parsed.data.ended_at).getTime();
  if (!(end > start) || end - start > 24 * 3600 * 1000) return failure("saveFail");
  const taskId = normUuid(parsed.data.task_id);
  let listId: string | null = null;
  if (taskId) {
    const { data: t, error: readError } = await supabase
      .from("tasks")
      .select("id, list_id")
      .eq("id", taskId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (readError || !t) return dbFailure(readError);
    listId = (t as { list_id: string | null }).list_id;
  }
  const { data, error } = await supabase
    .from("focus_sessions")
    .insert({
      user_id: user.id,
      task_id: taskId,
      list_id: listId,
      started_at: new Date(start).toISOString(),
      ended_at: new Date(end).toISOString(),
      duration_seconds: Math.floor((end - start) / 1000),
      note: parsed.data.note,
    })
    .select()
    .single();
  if (error || !data) return dbFailure(error);
  revalidateFocus();
  return success(data);
}

export async function deleteSession(id: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return failure("auth");
  const { data, error } = await supabase
    .from("focus_sessions")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id)
    .not("ended_at", "is", null)
    .select()
    .maybeSingle();
  if (error || !data) return dbFailure(error);
  revalidateFocus();
  return success(data);
}

export async function getFocusRange(fromISO: string, toISO: string) {
  const { user, supabase } = await getSessionUser();
  if (!user) return [];
  const from = new Date(fromISO).toISOString(),
    to = new Date(toISO).toISOString();
  if (from >= to) throw Error("Invalid period");
  const rows: { task_id: string | null }[] = [];
  for (;;) {
    const { data, error, count } = await supabase
      .from("focus_sessions")
      .select("*, tasks(title,estimated_hours), task_lists(name, color)", { count: "exact" })
      .eq("user_id", user.id)
      .or("ended_at.is.null,ended_at.gt." + from)
      .lt("started_at", to)
      .order("started_at")
      .order("id")
      .range(rows.length, rows.length + 199);
    if (error || !data || count === null) throw Error("Focus unavailable");
    rows.push(...data);
    if (rows.length >= count) break;
    if (!data.length) throw Error("Incomplete range");
  }
  const ids = [...new Set(rows.flatMap((row) => (row.task_id ? [row.task_id] : [])))];
  if (!ids.length) return rows;
  const { data, error } = await supabase.rpc("task_focus_totals", { ids });
  if (error || !data) throw Error("Focus totals unavailable");
  const totals = z.record(z.string(), z.number().nonnegative()).parse(data);
  return rows.map((row) => ({ ...row, lifetime_seconds: row.task_id ? (totals[row.task_id] ?? 0) : null }));
}

export async function advanceFocus(finished: string, completed: string, sessionId: string, revision: number) {
  const { supabase, user } = await getSessionUser();
  if (!user) return "stopFailed";
  const { data, error } = await supabase.rpc("advance_focus", {
    finished,
    completed,
    session_id: sessionId,
    session_version: revision,
  });
  if (error || !data) return "stopFailed";
  revalidateFocus();
  return data as string;
}

async function focusCommand(command: string, payload: Record<string, unknown>) {
  const { user, supabase } = await getSessionUser();
  if (!user) return failure("auth");
  const { data, error } = await supabase.rpc("focus_control", { command, payload });
  if (error || !data?.row) return dbFailure(error);
  if (data.affected) revalidateFocus();
  return success(data.row as FocusSession, data.affected);
}
const identity = { id: z.uuid(), revision: z.number().int().positive() };
export async function changePhase(op: string, id: string, revision: number) {
  const input = z
    .object({ ...identity, op: z.enum(["pause", "resume", "finish", "continue", "tick"]) })
    .safeParse({ op, id, revision });
  if (!input.success) return failure("saveFail");
  return focusCommand(op, { id, revision });
}
const instant = z.iso.datetime({ offset: true });
export async function reviseSession(input: unknown) {
  const parsed = z
    .union([
      z.object({ ...identity, at: instant }),
      z.object({
        ...identity,
        task_id: z.uuid().nullable(),
        note: z.string().trim().max(500),
        segments: z
          .array(
            z.object({ kind: z.enum(["work", "pause", "ready", "break"]), start: instant, end: instant }),
          )
          .min(1),
      }),
    ])
    .safeParse(input);
  if (!parsed.success) return failure("saveFail");
  return focusCommand("at" in parsed.data ? "split" : "edit", parsed.data);
}

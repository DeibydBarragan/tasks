"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { failure, success, dbFailure } from "@/lib/action-result";
import { addDaysISO } from "@/lib/dates";
import type { Task } from "@/lib/types";

const TASK_PATHS = ["/hoy", "/proximos", "/tareas", "/eisenhower", "/calendario"];

function revalidateTasks(paths: string[] = TASK_PATHS) {
  for (const p of paths) revalidatePath(p);
  revalidatePath("/(authenticated)", "layout");
}

const taskSchema = z.object({
  title: z.string().trim().min(1, "needTitle").max(120),
  description: z.string().trim().max(2000).nullable(),
  list_id: z.string().uuid().nullable().or(z.literal("")),
  due_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .or(z.literal("")),
  due_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
    .or(z.literal("")),
  priority: z.coerce.number().int().min(1).max(4),
  is_urgent: z.boolean(),
  is_important: z.boolean(),
  next_task_id: z.string().uuid().nullable().or(z.literal("")).optional(),
  previous_task_id: z.string().uuid().nullable().or(z.literal("")).optional(),
  estimated_hours: z.number().min(0).max(999).nullable(),
  reminders: z
    .array(z.object({ id: z.string().uuid().nullable(), at: z.string().datetime({ offset: true }) }))
    .max(10)
    .optional(),
  checklist: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        text: z.string().trim().min(1).max(120),
        done: z.boolean(),
      }),
    )
    .max(30)
    .optional(),
});

function normEmpty(v: string | null | undefined | ""): string | null {
  if (!v) return null;
  const t = v.trim();
  return t ? t : null;
}

function json(fd: FormData, key: string) {
  if (!fd.has(key)) return undefined;
  try {
    return JSON.parse(String(fd.get(key)));
  } catch {
    return null;
  }
}
function parseTaskInput(formData: FormData) {
  const hoursRaw = String(formData.get("estimated_hours") ?? "").trim();
  const hoursNum = hoursRaw === "" ? null : Math.round(Number(hoursRaw) * 10) / 10;
  return taskSchema.safeParse({
    title: String(formData.get("title") ?? ""),
    description: normEmpty(String(formData.get("description") ?? "")),
    list_id: String(formData.get("list_id") ?? ""),
    due_date: String(formData.get("due_date") ?? ""),
    due_time: String(formData.get("due_time") ?? ""),
    priority: Number(formData.get("priority") ?? 4),
    is_urgent: formData.get("is_urgent") === "1" || formData.get("is_urgent") === "on",
    is_important: formData.get("is_important") === "1" || formData.get("is_important") === "on",
    next_task_id: String(formData.get("next_task_id") ?? ""),
    previous_task_id: String(formData.get("previous_task_id") ?? ""),
    estimated_hours: hoursNum,
    reminders: json(formData, "reminders"),
    checklist: json(formData, "checklist"),
  });
}

async function change(op: string, args: Record<string, unknown>) {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return failure("auth");
  const { data, error } = await db.rpc("task_change", { op, args });
  if (error || !data) return dbFailure(error);
  revalidateTasks();
  revalidatePath("/ajustes");
  revalidatePath("/enfoque", "layout");
  return success(data.row as Task | undefined, data.affected);
}
function save(fd: FormData, id?: string, link?: { target: string; side: string; targetVersion?: string }) {
  const parsed = parseTaskInput(fd);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return failure(issue.message === "needTitle" ? "needTitle" : "saveFail", String(issue.path[0]));
  }
  const { reminders, previous_task_id, next_task_id, checklist, ...task } = parsed.data;
  if (id && (!fd.get("version") || !checklist)) return failure("conflict");
  return change(id ? "edit" : "create", {
    id: id ?? fd.get("draft_id") ?? undefined,
    version: id ? fd.get("version") : undefined,
    reminders,
    task: {
      ...task,
      list_id: normEmpty(task.list_id),
      due_date: normEmpty(task.due_date),
      due_time: normEmpty(task.due_time),
      checklist: checklist ?? [],
    },
    previous: fd.has("previous_task_id") ? normEmpty(previous_task_id) : undefined,
    ...(link ?? (next_task_id ? { target: next_task_id, side: "before" } : {})),
  });
}
export async function createTask(fd: FormData) {
  return save(fd);
}
export async function readCurrentTask(id: string) {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return null;
  const { data, error } = await db
    .from("tasks")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw Error("Task unavailable");
  return data as Task | null;
}
export async function updateTask(id: string, fd: FormData) {
  return save(fd, id);
}
export async function moveOverdueTasksToToday(taskIds: string[], today: string) {
  if (!z.array(z.uuid()).min(1).safeParse(taskIds).success || !z.iso.date().safeParse(today).success)
    return failure("saveFail");
  const res = await change("overdue", { ids: taskIds, today });
  return { ...res, count: res.affected };
}
export async function getTaskReminders(taskId: string) {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return failure("auth");
  const { data, error } = await db.rpc("read_reminders", { task: taskId });
  if (error || !data) return dbFailure(error);
  return success(data as { id: string; remind_at: string; sent: boolean }[]);
}
export async function deleteReminder(id: string, task: string) {
  return change("remove_reminder", { id: task, reminder: id });
}

export async function setTaskStatus(
  id: string,
  completed: boolean,
  expectedCompletedAt?: string,
  version?: string,
) {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return failure("auth");
  const { data, error } = await db.rpc("task_change", {
    op: "status",
    args: { id, status: completed ? "completed" : "pending", expected: expectedCompletedAt, version },
  });
  if (error || !data?.row) return dbFailure(error);
  revalidateTasks();
  return {
    ...success(data.row as Task, data.affected),
    completedAt: data.row.completed_at as string | null,
    next: completed ? (data.next as { id: string; title: string } | null) : null,
  };
}
export async function setTodayTaskStatus(
  id: string,
  completed: boolean,
  expectedCompletedAt?: string,
  version?: string,
) {
  return setTaskStatus(id, completed, expectedCompletedAt, version);
}
export async function moveTodayTaskToTomorrow(id: string, today: string) {
  if (!z.string().uuid().safeParse(id).success || !/^\d{4}-\d{2}-\d{2}$/.test(today))
    return failure("saveFail");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return failure("auth");
  const { data, error } = await supabase
    .from("tasks")
    .update({ due_date: addDaysISO(today, 1), updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .is("archived_at", null)
    .eq("status", "pending")
    .eq("due_date", today)
    .select("*")
    .maybeSingle();
  if (error || !data) return error ? dbFailure(error) : failure("conflict");
  revalidateTasks();
  return success(data);
}

export async function setTodayChecklistItem(id: string, itemId: string, done: boolean, version?: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return failure("auth");
  const { data: task, error: readError } = await supabase
    .from("tasks")
    .select("checklist, updated_at, status")
    .eq("id", id)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .is("archived_at", null)
    .maybeSingle();
  if (readError) return dbFailure(readError);
  if (!task || task.status !== "pending") return failure("saveFail");
  if (version !== undefined && task.updated_at !== version) return failure("conflict");
  const items = (task.checklist ?? []) as { id: string; text: string; done: boolean }[];
  if (!items.some((item) => item.id === itemId)) return failure("saveFail");
  let update = supabase
    .from("tasks")
    .update({
      checklist: items.map((item) => (item.id === itemId ? { ...item, done } : item)),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .is("archived_at", null)
    .eq("status", "pending");
  update = task.updated_at ? update.eq("updated_at", task.updated_at) : update.is("updated_at", null);
  const { data, error } = await update.select("*").maybeSingle();
  if (error || !data) return error ? dbFailure(error) : failure("conflict");
  revalidateTasks();
  return success(data);
}

export async function deleteTask(id: string, version?: string, stopActive = false) {
  return change("delete", { id, version, stopActive });
}
export async function clearCompleted() {
  return change("clear", {});
}
export async function updateChainMetadata(
  id: string,
  name: string | null,
  time: string | null,
  version?: string,
) {
  return change("metadata", { id, version, name: name?.trim() || null, time: time?.trim() || null });
}
export async function addTaskToChain({
  headTaskId,
  tailTaskId,
  position,
  formData,
  existingTaskId,
  version,
  targetVersion,
}: {
  headTaskId: string;
  tailTaskId: string;
  position: "start" | "end";
  formData?: FormData;
  existingTaskId?: string;
  version?: string;
  targetVersion?: string;
}) {
  const link =
    position === "start" ? { target: headTaskId, side: "before" } : { target: tailTaskId, side: "after" };
  if (formData) return save(formData, undefined, { ...link, targetVersion });
  return change("move", { id: existingTaskId, version, targetVersion, ...link });
}
export async function moveOrChainTask({
  sourceTaskId,
  targetTaskId,
  position,
  version,
  targetVersion,
}: {
  version?: string;
  targetVersion?: string;
  sourceTaskId: string;
  targetTaskId: string;
  position: "before" | "after";
}) {
  return change("move", { id: sourceTaskId, version, targetVersion, target: targetTaskId, side: position });
}
export async function disconnectTasks(id: string, version?: string) {
  return change("move", { id, version, side: "cut" });
}
export async function unchainTask(id: string, version?: string) {
  return change("move", { id, version, side: "detach" });
}
async function patch(id: string, values: Partial<Task>) {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return failure("auth");
  const { data, error } = await db
    .from("tasks")
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .is("archived_at", null)
    .select()
    .maybeSingle();
  if (error || !data) return dbFailure(error);
  revalidateTasks();
  return success(data);
}
export async function moveTaskList(id: string, listId: string | null) {
  return patch(id, { list_id: listId });
}
export async function moveTaskQuadrant(id: string, isUrgent: boolean, isImportant: boolean) {
  return patch(id, { is_urgent: isUrgent, is_important: isImportant });
}
type OrderAnchor = Pick<Task, "id" | "updated_at">;
export async function reorderTasks(
  source: OrderAnchor,
  anchor: OrderAnchor,
  after: boolean,
  sort: import("@/lib/types").SortOption,
) {
  if (!source?.id || !anchor?.id || source.id === anchor.id || sort === "created_at")
    return failure("orderConflict");
  const db = await createClient();
  const { data, error } = await db.rpc("move_relative", {
    source_id: source.id,
    anchor_id: anchor.id,
    place_after: after,
    sort_mode: sort,
    source_version: source.updated_at,
    anchor_version: anchor.updated_at,
  });
  if (error || !data) return dbFailure(error);
  revalidateTasks();
  return success(null, data);
}

export async function restoreTask(id: string, standalone = false) {
  return change("restore", { id, standalone });
}
export async function archiveList(id: string, archive: boolean) {
  return change("archive_list", { id, archive });
}
export async function emptyTrash(confirm: string) {
  return change("empty", { confirm });
}

export async function recoveryPage(after?: string) {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) throw Error("auth");
  const { data, error } = await db.rpc("recovery_page", { after_id: after ?? null });
  if (error || !data) throw Error("Recovery unavailable");
  return data as {
    trash: { title: string; id: string; deleted_at: string }[];
    archives: { name: string; id: string }[];
    total: number;
  };
}

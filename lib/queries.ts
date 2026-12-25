import { validZone } from "./time";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { computeGlobalTaskStreak } from "@/lib/streak";
import type { TaskList, Streak, Task } from "./types";
import { collectPages, type Filters, type MatrixPages, type TaskPage } from "./task-page";

export const getSessionUser = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
});
export const getUserAndProfile = cache(async () => {
  const { supabase, user } = await getSessionUser();
  if (!user) return { supabase, user: null, profile: null };
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("name,time_zone,trash_days,week_start")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw Error("Profile unavailable");
  return {
    supabase,
    user,
    profile: profile
      ? {
          name: profile.name as string | null,
          weekStart: Number(profile.week_start ?? 1),
          zone: validZone(profile.time_zone),
          hasZone: !!profile.time_zone,
          retention: profile.trash_days as number,
        }
      : null,
  };
});
const activity = cache(async () => {
  const { supabase, user } = await getSessionUser();
  if (!user) throw Error("auth");
  const { data, error } = await supabase.rpc("activity_days");
  if (error || !data) throw Error("Activity unavailable");
  return data as { dates: string[]; today: string };
});
export async function getCompletedTaskDates() {
  return new Set((await activity()).dates);
}
export async function getStreak(todayISO?: string): Promise<Streak> {
  const day = await activity();
  return computeGlobalTaskStreak(new Set(day.dates), todayISO ?? day.today);
}
export async function getTaskLists(): Promise<TaskList[]> {
  const { supabase, user } = await getSessionUser();
  if (!user) throw Error("auth");
  const lists: TaskList[] = [];
  for (;;) {
    const { data, error, count } = await supabase
      .from("task_lists")
      .select("*", { count: "exact" })
      .eq("user_id", user.id)
      .is("archived_at", null)
      .order("position")
      .order("created_at")
      .order("id")
      .range(lists.length, lists.length + 199);
    if (error || !data || count === null) throw Error("Lists unavailable");
    lists.push(...(data as TaskList[]));
    if (lists.length >= count) return lists;
    if (!data.length) throw Error("Incomplete lists");
  }
}
export async function getTaskPage(filters: Filters, cursor: unknown[] | null = null, size = 200) {
  const { supabase, user } = await getSessionUser();
  if (!user) throw Error("auth");
  const { data, error } = await supabase.rpc("task_page", {
    filters: { ...filters, q: filters.q?.trim() },
    cursor_key: cursor,
    page_size: size,
  });
  if (error || !data) throw Error("Tasks unavailable");
  return data as TaskPage;
}
export async function getTasks(filters: Filters = {}) {
  const context = new Map<string, Task>();
  const rows = await collectPages<Task>(async (cursor) => {
    const page = await getTaskPage(filters, cursor);
    for (const t of page.context) context.set(t.id, t);
    return page;
  });
  for (const t of rows) context.delete(t.id);
  return [...rows, ...context.values()];
}

export async function getMatrixPages(filters: Filters) {
  const { user, supabase } = await getSessionUser();
  if (!user) throw Error("auth");
  const { data, error } = await supabase.rpc("matrix_pages", {
    filters: { ...filters, q: filters.q?.trim() },
  });
  if (error || !data) throw Error("Matrix unavailable");
  return data as MatrixPages;
}

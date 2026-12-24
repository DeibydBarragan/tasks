"use server";
import { getTaskPage, getTasks, getSessionUser, getMatrixPages } from "@/lib/queries";
import type { Filters } from "@/lib/task-page";
export async function loadPage(filters: Filters, cursor: unknown[] | null) {
  return getTaskPage({ ...filters, context: true }, cursor, 40);
}
export async function taskOptions(query: string, includeDone: boolean, after: string | null) {
  const { user, supabase } = await getSessionUser();
  if (!user) throw Error("auth");
  const { data, error } = await supabase.rpc("task_choices", {
    term: query.trim(),
    include_done: includeDone,
    after_id: after,
  });
  if (error || !data) throw Error("Options unavailable");
  const rows = data.slice(0, 30) as {
    id: string;
    label: string;
    sublabel?: string;
    color?: string;
    icon?: string;
  }[];
  return { rows, next: data.length > 30 ? rows.at(-1)!.id : null };
}
export async function loadMatrix(filters: Filters) {
  return getMatrixPages(filters);
}

export async function loadScope(filters: Filters) {
  return getTasks(filters);
}

"use server";
import { getTaskPage, getTasks } from "@/lib/queries";
import type { Filters } from "@/lib/task-page";
export async function loadPage(filters: Filters, cursor: unknown[] | null) {
  return getTaskPage({ ...filters, context: true }, cursor, 40);
}
export async function taskOptions() {
  return (await getTasks({ done: false })).map(({ id, title, list_id }) => ({ id, title, list_id }));
}

export async function loadScope(filters: Filters) {
  return getTasks(filters);
}

import { taskDays } from "./schedule";
import type { Filters } from "./task-page";
import type { SortOption, Task } from "@/lib/types";
import type { Lang } from "@/lib/i18n/dictionaries";

/** Filtra por texto en título y descripción (tiempo real, insensible a mayúsculas). */
export function filterTasksByQuery(tasks: Task[], query: string): Task[] {
  const q = query.trim().toLowerCase();
  if (!q) return tasks;
  return tasks.filter(
    (t) => t.title.toLowerCase().includes(q) || (t.description ?? "").toLowerCase().includes(q),
  );
}

/** Oculta las completadas si el switch está apagado. */
export function filterCompleted(tasks: Task[], showCompleted: boolean): Task[] {
  if (showCompleted) return tasks;
  return tasks.filter((t) => t.status !== "completed");
}

function statusRank(t: { status: "pending" | "completed" }): number {
  return t.status === "completed" ? 1 : 0;
}

// PostgREST serializes UTC instants with variable fractional precision. Preserve microseconds.
function instant(value: string) {
  const fraction = value?.match(/\.(\d+)/)?.[1] ?? "";
  return Date.parse(value) * 1000 + Number(fraction.padEnd(6, "0").slice(3, 6));
}

function compareGroup(a: OrderKey, b: OrderKey, sort: SortOption) {
  const rank = statusRank(a) - statusRank(b);
  if (rank) return rank;
  switch (sort) {
    case "due_date":
      if (!a.due_date || !b.due_date) return Number(!a.due_date) - Number(!b.due_date);
      return a.due_date.localeCompare(b.due_date) || (a.due_time ?? "").localeCompare(b.due_time ?? "");
    case "priority":
      return a.priority - b.priority;
    case "title":
      return a.title.toLowerCase().localeCompare(b.title.toLowerCase(), "en-US");
    case "created_at":
      return instant(b.created_at) - instant(a.created_at);
    case "manual":
      return 0;
  }
}

export function sortTasks(tasks: Task[], sort: SortOption): Task[] {
  return [...tasks].sort(
    (a, b) =>
      compareGroup(a, b, sort) ||
      (sort !== "created_at" ? a.position - b.position : 0) ||
      a.id.localeCompare(b.id),
  );
}

/** Filtra por lista: "all" todo, "none" sin lista, o id concreto. */
export function filterByList<T extends { list_id: string | null }>(
  tasks: T[],
  listId: string | "all" | "none",
): T[] {
  if (listId === "all") return tasks;
  if (listId === "none") return tasks.filter((t) => !t.list_id);
  return tasks.filter((t) => t.list_id === listId);
}

/** Apply the same inclusive civil-day windows and pending-only overdue rule as task_page. */
export function selectTasks(tasks: Task[], filters: Filters): Task[] {
  const { from, to, today, quadrant, list = "all", sort = "created_at" } = filters;
  const scoped = filterByList(filterCompleted(tasks, filters.done ?? true), list).filter((task) => {
    const days = taskDays(task);
    if ((from || to) && !days.some((day) => (!from || day >= from) && (!to || day <= to))) return false;
    if (today && !days.some((day) => day === today || (day < today && task.status === "pending")))
      return false;
    if (!quadrant) return true;
    return (
      quadrant ===
      (task.is_urgent
        ? task.is_important
          ? "do"
          : "delegate"
        : task.is_important
          ? "schedule"
          : "eliminate")
    );
  });
  return sortTasks(filterTasksByQuery(scoped, filters.q ?? ""), sort);
}

export function applyTaskFilters(
  tasks: Task[],
  opts: { query: string; showCompleted: boolean; sort: SortOption; lang?: Lang },
) {
  return selectTasks(tasks, { q: opts.query, done: opts.showCompleted, sort: opts.sort });
}

type OrderKey = Pick<Task, "due_date" | "due_time" | "priority" | "title" | "status" | "created_at">;

export function orderRespectsSort(tasks: OrderKey[], sort: SortOption): boolean {
  return tasks.every((row, index) => !index || compareGroup(tasks[index - 1], row, sort) <= 0);
}

export function canMove(a: Task, b: Task | undefined, sort: SortOption) {
  if (!b || a.status !== b.status) return false;
  switch (sort) {
    case "manual":
      return true;
    case "due_date":
      return a.due_date === b.due_date && a.due_time === b.due_time;
    case "priority":
      return a.priority === b.priority;
    case "title":
      return a.title.toLowerCase() === b.title.toLowerCase();
    default:
      return false;
  }
}

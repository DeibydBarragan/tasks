import type { Task } from "./types";

type Dates = Pick<Task, "scheduled_date" | "scheduled_time" | "due_date" | "due_time">;

export function taskDays(task: Dates) {
  return [...new Set([task.scheduled_date, task.due_date].filter((day): day is string => !!day))];
}

export function afterDeadline(task: Dates) {
  if (!task.scheduled_date || !task.due_date) return false;
  return (
    task.scheduled_date > task.due_date ||
    (task.scheduled_date === task.due_date &&
      !!task.scheduled_time &&
      !!task.due_time &&
      task.scheduled_time > task.due_time)
  );
}

function past(
  date: string | null | undefined,
  time: string | null | undefined,
  today: string,
  clock: string,
) {
  return !!date && (date < today || (date === today && !!time && time < clock));
}

export function isOverdue(task: Dates & Pick<Task, "status">, today: string, clock: string) {
  return task.status === "pending" && past(task.due_date, task.due_time, today, clock);
}

// Each row gets one section. An elapsed deadline takes priority over today's plan.
export function todaySection(task: Dates & Pick<Task, "status">, today: string, clock: string) {
  if (isOverdue(task, today, clock)) return "overdue";
  if (taskDays(task).includes(today)) return "today";
  if (task.status === "pending" && past(task.scheduled_date, task.scheduled_time, today, clock))
    return "latePlan";
}

import type { FocusSessionRow } from "./focus-week";

export function variance(hours: number | null | undefined, actual: number) {
  const estimate = Math.round((hours ?? 0) * 3600);
  if (estimate <= 0) return null;
  const difference = actual - estimate;
  return { estimate, difference, percent: Math.round((difference * 1000) / estimate) / 10 };
}

type Entry = { id: string; title: string; period: number; total: number; delta: ReturnType<typeof variance> };

export function summarizeTime(
  sessions: Pick<
    FocusSessionRow,
    "task_id" | "tasks" | "duration_seconds" | "lifetime_seconds" | "provisional"
  >[],
) {
  const tasks = new Map<string, Entry>();
  let free = 0,
    provisional = 0;
  for (const row of sessions) {
    const seconds = row.duration_seconds ?? 0;
    if (row.provisional) {
      provisional += seconds;
      continue;
    }
    if (!row.task_id) {
      free += seconds;
      continue;
    }
    const total = row.lifetime_seconds ?? 0;
    const entry = tasks.get(row.task_id) ?? {
      id: row.task_id,
      title: row.tasks?.title ?? "",
      period: 0,
      total,
      delta: variance(row.tasks?.estimated_hours, total),
    };
    entry.period += seconds;
    tasks.set(entry.id, entry);
  }
  return { free, provisional, tasks: [...tasks.values()] };
}

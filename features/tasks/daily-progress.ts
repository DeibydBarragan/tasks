import type { Task } from "@/lib/types";

export function dailyProgress(tasks: Task[]) {
  const completedCount = tasks.filter((task) => task.status === "completed").length;
  const taskProgress = tasks.map(({ id, status, checklist }) => {
    const steps = checklist ?? [];
    const value =
      status === "completed" ? 1 : steps.length ? steps.filter((step) => step.done).length / steps.length : 0;
    return { id, value };
  });
  const progressPercent = tasks.length
    ? (taskProgress.reduce((sum, task) => sum + task.value, 0) * 100) / tasks.length
    : 0;
  return { completedCount, taskProgress, progressPercent };
}

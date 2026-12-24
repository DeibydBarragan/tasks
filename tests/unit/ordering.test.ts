import { it, expect } from "vitest";
import { orderRespectsSort, sortTasks } from "@/lib/task-filters";
import type { Task } from "@/lib/types";
it("allows pending before completed even with a lower priority, never the inverse", () => {
  const pending = { status: "pending", priority: 4 } as Task;
  const done = { status: "completed", priority: 1 } as Task;
  for (const mode of ["priority", "manual"] as const) {
    expect(orderRespectsSort([pending, done], mode)).toBe(true);
    expect(orderRespectsSort([done, pending], mode)).toBe(false);
  }
});
it("uses position then ID for undated tasks", () => {
  const tasks = [
    { position: 2, id: "a" },
    { position: 1, id: "d" },
    { position: 1, id: "b" },
  ] as Task[];
  expect(sortTasks(tasks, "due_date").map((t) => t.id)).toEqual(["b", "d", "a"]);
});

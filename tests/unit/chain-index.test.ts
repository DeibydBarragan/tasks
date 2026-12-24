import { expect, it } from "vitest";
import { buildTaskChains, chainIndex } from "@/lib/chains";
import type { Task } from "@/lib/types";

it("shares one chain and predecessor index per immutable snapshot", () => {
  const tasks = [
    { id: "b", title: "Match", next_task_id: "c" },
    { id: "c", title: "End", next_task_id: null },
    { id: "a", title: "Start", next_task_id: "b" },
  ] as Task[];
  const index = chainIndex(tasks);
  expect(chainIndex(tasks)).toBe(index);
  expect(buildTaskChains(tasks)).toBe(index.chains);
  expect(index.previous.get("b")?.id).toBe("a");
  expect(index.byTask.get("b")?.tasks.map((t) => t.id)).toEqual(["a", "b", "c"]);
  expect(chainIndex(tasks.slice(0, 2)).previous.has("b")).toBe(false);
});

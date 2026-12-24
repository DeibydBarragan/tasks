import type { Task, SortOption } from "./types";
export type QuadrantKey = "do" | "schedule" | "delegate" | "eliminate";
export type MatrixPages = Record<QuadrantKey, TaskPage>;
export type Filters = {
  quadrant?: QuadrantKey;
  q?: string;
  sort?: SortOption;
  list?: string;
  done?: boolean;
  today?: string;
  from?: string;
  to?: string;
  context?: boolean;
};
export type TaskPage = {
  items: Task[];
  context: Task[];
  cursor: unknown[] | null;
  pending: number;
  completed: number;
  total: number;
  counts: Record<string, number> | null;
};
export async function collectPages<T>(
  fetchPage: (cursor: unknown[] | null) => Promise<{ items: T[]; cursor: unknown[] | null; total: number }>,
) {
  const rows: T[] = [];
  let cursor: unknown[] | null = null;
  for (;;) {
    const page = await fetchPage(cursor);
    rows.push(...page.items);
    if (rows.length >= page.total) return rows;
    if (!page.items.length || !page.cursor || JSON.stringify(cursor) === JSON.stringify(page.cursor))
      throw Error("Incomplete page");
    cursor = page.cursor;
  }
}

/** Keep one copy per ID. A matching row always takes precedence over its chain context. */
export function appendTaskPage(previous: TaskPage, next: TaskPage): TaskPage {
  const items = new Map([...previous.items, ...next.items].map((task) => [task.id, task]));
  if (items.size <= previous.items.length && items.size < next.total) throw Error("Page unchanged");
  const context = new Map([...previous.context, ...next.context].map((task) => [task.id, task]));
  for (const id of items.keys()) context.delete(id);
  return { ...next, items: [...items.values()], context: [...context.values()] };
}

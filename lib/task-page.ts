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

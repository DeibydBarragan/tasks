import { createClient } from "@supabase/supabase-js";
import { it, expect, vi } from "vitest";
import { account, admin, url } from "../local";
import { getTaskPage } from "@/lib/queries";
import { selectTasks } from "@/lib/task-filters";
import { appendTaskPage, type Filters } from "@/lib/task-page";
import { buildTaskChains } from "@/lib/chains";
import { moveTaskList, moveTaskQuadrant } from "@/actions/tasks";
import type { Task } from "@/lib/types";

let owner: Awaited<ReturnType<typeof account>>;
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => owner.db }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

it("matches SQL across all orders, statuses, periods, lists, quadrants and text", async () => {
  owner = await account();
  try {
    const list = (await owner.db.from("task_lists").select().single()).data!.id;
    const { data, error } = await owner.db
      .from("tasks")
      .insert(
        ["Bravo", "Año", "Árbol", "bravo", "Alfa", "Casa", "Día", "Día", "Zeta", "Árbol", "casa", "Día"].map(
          (title, i) => ({
            title,
            user_id: owner.id,
            description: i % 2 ? "Mi descripción" : null,
            position: i % 3,
            list_id: i % 2 ? list : null,
            priority: (i % 4) + 1,
            is_urgent: !!(i % 2),
            is_important: i % 4 < 2,
            status: i % 3 ? "pending" : "completed",
            completed_at: i % 3 ? null : "2026-12-20T00:00:00Z",
            scheduled_date: i % 2 ? "2026-12-19" : "2026-12-22",
            due_date: i % 4 ? "2026-12-" + (20 + (i % 4)) : null,
            created_at: i % 2 ? "2026-12-19T00:00:00.000002Z" : "2026-12-19T00:00:00Z",
          }),
        ),
      )
      .select();
    expect(error).toBeNull();
    const rows = data as Task[];
    const scopes: Filters[] = [
      {},
      { done: false },
      { q: "  DESCRIPCIÓN " },
      { list },
      { list: "none", done: false },
      { today: "2026-12-22" },
      { from: "2026-12-21", to: "2026-12-22" },
      { quadrant: "schedule" },
      { quadrant: "delegate", q: "dí" },
    ];
    for (const scope of scopes) {
      for (const sort of ["priority", "manual", "title", "created_at", "due_date"] as const) {
        const filters = { ...scope, sort };
        const page = await getTaskPage(filters);
        const expected = selectTasks(rows, filters);
        expect(
          page.items.map((r) => r.id),
          JSON.stringify(filters),
        ).toEqual(expected.map((r) => r.id));
        expect(page.total).toBe(expected.length);
        const allLists = selectTasks(rows, { ...filters, list: "all", done: false, quadrant: undefined });
        expect(Object.values(page.counts ?? {}).reduce((a, b) => a + b, 0)).toBe(allLists.length);
        expect(page.pending).toBe(expected.filter((r) => r.status === "pending").length);
      }
    }
    const row = rows[0];
    expect((await moveTaskQuadrant(row.id, true, true, row.updated_at)).ok).toBe(true);
    expect((await moveTaskList(row.id, list, row.updated_at)).error).toBe("conflict");
  } finally {
    await admin.auth.admin.deleteUser(owner.id);
  }
});

it("returns a complete chain for the middle match and merges overlapping context across pages", async () => {
  owner = await account();
  try {
    let next: string | null = null;
    for (const title of ["C", "B", "A"]) {
      const result: { error: unknown; data: { id: string } | null } = await owner.db
        .from("tasks")
        .insert({ title, user_id: owner.id, next_task_id: next, position: title.charCodeAt(0) })
        .select("id")
        .single();
      expect(result.error).toBeNull();
      next = result.data!.id;
    }
    const filters = { context: true, sort: "manual" } as const;
    const match = await getTaskPage({ ...filters, q: "B" });
    expect(match.pending).toBe(1);
    expect(match.counts).toEqual({ none: 1 });
    const matrix = await owner.db.rpc("matrix_pages", { filters: { q: "B" } });
    expect(matrix.data).toMatchObject({ do: { counts: { none: 1 } } });
    expect(match.items.map((r) => r.title)).toEqual(["B"]);
    expect(match.context.map((r) => r.title).sort()).toEqual(["A", "C"]);
    let page = await getTaskPage(filters, null, 1);
    for (let i = 0; i < 2; i++) {
      page = appendTaskPage(page, await getTaskPage(filters, page.cursor, 1));
      const rows = [...page.items, ...page.context];
      expect(rows).toHaveLength(3);
      const chains = buildTaskChains(rows);
      expect(chains).toHaveLength(1);
      expect(chains[0].tasks.map((r) => r.title)).toEqual(["A", "B", "C"]);
    }
    expect(page.context).toHaveLength(0);
  } finally {
    await admin.auth.admin.deleteUser(owner.id);
  }
});

it("keeps the matrix, selectors, moves and continuation private for anonymous clients", async () => {
  const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const results = await Promise.all([
    anon.rpc("matrix_pages", { filters: {} }),
    anon.rpc("task_choices", { term: "", include_done: true }),
    anon.rpc("move_relative", {
      source_id: id,
      anchor_id: crypto.randomUUID(),
      place_after: true,
      sort_mode: "manual",
      source_version: now,
      anchor_version: now,
    }),
    anon.rpc("advance_focus", {
      finished: id,
      completed: now,
      session_id: crypto.randomUUID(),
      session_version: 1,
    }),
  ]);
  for (const result of results) {
    expect(result.data).toBeNull();
    expect([401, 403]).toContain(result.status);
  }
});

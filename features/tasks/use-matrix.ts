"use client";
import { useEffect, useMemo, useState, useRef } from "react";
import { loadMatrix, loadPage } from "@/actions/pages";
import type { MatrixPages, QuadrantKey } from "@/lib/task-page";
import type { SortOption } from "@/lib/types";

export function useMatrix(
  initial: MatrixPages,
  query: string,
  list: string,
  done: boolean,
  sort: SortOption,
) {
  const [pages, setPages] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revision, retry] = useState(0);
  const current = useRef(0);
  const filters = useMemo(() => ({ q: query.trim(), list, done, sort }), [query, list, done, sort]);
  useEffect(() => {
    const counter = current;
    const token = ++counter.current;
    const timer = setTimeout(
      async () => {
        setBusy(true);
        setFailed(false);
        try {
          const next =
            !filters.q && filters.list === "all" && !filters.done && filters.sort === "priority"
              ? initial
              : await loadMatrix(filters);
          if (token === current.current) setPages(next);
        } catch {
          if (token === current.current) setFailed(true);
        } finally {
          if (token === current.current) setBusy(false);
        }
      },
      filters.q ? 200 : 0,
    );
    return () => {
      clearTimeout(timer);
      counter.current++;
    };
  }, [initial, filters, revision]);
  async function more(quadrant: QuadrantKey) {
    if (busy || !pages[quadrant].cursor) return;
    const token = current.current;
    setBusy(true);
    try {
      const page = pages[quadrant];
      const next = await loadPage({ ...filters, quadrant }, page.cursor);
      if (token !== current.current) return;
      const items = [...new Map([...page.items, ...next.items].map((row) => [row.id, row])).values()];
      if (items.length === page.items.length && items.length < next.total) throw Error("Page unchanged");
      setPages({ ...pages, [quadrant]: { ...next, items, context: [...page.context, ...next.context] } });
    } catch {
      if (token === current.current) setFailed(true);
    } finally {
      if (token === current.current) setBusy(false);
    }
  }
  const rows = useMemo(() => Object.values(pages).flatMap((p) => p.items), [pages]);
  const tasks = useMemo(
    () =>
      Array.from(
        new Map([...Object.values(pages).flatMap((p) => p.context), ...rows].map((t) => [t.id, t])).values(),
      ),
    [pages, rows],
  );
  return { tasks, rows, pages, busy, failed, more, retry: () => retry((v) => v + 1) };
}

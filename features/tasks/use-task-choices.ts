"use client";
import { useState, useEffect, useRef } from "react";
import { taskOptions } from "@/actions/pages";
type Page = Awaited<ReturnType<typeof taskOptions>>;
const empty: Page = { rows: [], next: null };
export function useTaskChoices(open: boolean, query: string, mode?: "pending" | "all") {
  const [result, setResult] = useState({ query: "", page: empty });
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open || !mode) return;
    const counter = request;
    const token = ++counter.current;
    const timer = setTimeout(
      async () => {
        setLoading(true);
        setFailed(false);
        try {
          const page = await taskOptions(query, mode === "all", null);
          if (token === request.current) setResult({ query, page });
        } catch {
          if (token === request.current) setFailed(true);
        } finally {
          if (token === request.current) setLoading(false);
        }
      },
      query ? 220 : 0,
    );
    return () => {
      counter.current++;
      clearTimeout(timer);
    };
  }, [open, query, mode, attempt]);
  async function more() {
    if (loading || !result.page.next || result.query !== query) return;
    const token = request.current;
    setLoading(true);
    try {
      const next = await taskOptions(query, mode === "all", result.page.next);
      if (token === request.current)
        setResult({ query, page: { rows: [...result.page.rows, ...next.rows], next: next.next } });
    } catch {
      if (token === request.current) setFailed(true);
    } finally {
      if (token === request.current) setLoading(false);
    }
  }
  return {
    page: query === result.query ? result.page : empty,
    failed,
    loading: loading || query !== result.query,
    more,
    retry: () => setAttempt((n) => n + 1),
  };
}

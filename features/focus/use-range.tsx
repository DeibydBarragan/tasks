"use client";

import { useEffect, useState } from "react";
import { useLang } from "@/components/language";
import type { FocusSessionRow } from "./focus-week";
import { useFocus } from "./context";

const empty: FocusSessionRow[] = [];

export function useFocusRange(start: number, end: number, initial?: FocusSessionRow[]) {
  const { active } = useFocus();
  const [revision, setRevision] = useState(0);
  const key = [start, end, revision, active?.session.id, active?.session.revision].join("/");
  const [result, setResult] = useState<{
    key: string;
    rows: FocusSessionRow[];
    failed: boolean;
  }>();
  const [seed, setSeed] = useState(() => (initial ? key : null));
  if (seed !== null && seed !== key) setSeed(null);
  const useInitial = seed === key && initial !== undefined;
  useEffect(() => {
    if (useInitial) return;
    const controller = new AbortController();
    const { signal } = controller;
    const query = new URLSearchParams({
      from: new Date(start).toISOString(),
      to: new Date(end).toISOString(),
    });
    async function load() {
      try {
        const response = await fetch("/api/focus/range?" + query, { cache: "no-store", signal });
        if (!response.ok) throw Error("Range unavailable");
        const { sessions } = await response.json();
        if (!Array.isArray(sessions)) throw Error("Invalid response");
        if (!signal.aborted) setResult({ key, rows: sessions, failed: false });
      } catch {
        if (!signal.aborted) setResult({ key, rows: empty, failed: true });
      }
    }
    void load();
    return () => controller.abort();
  }, [key, start, end, useInitial]);
  return {
    raw: useInitial ? initial : result?.key === key ? result.rows : empty,
    failed: !useInitial && result?.key === key && result.failed,
    loading: !useInitial && result?.key !== key,
    reload: () => setRevision((value) => value + 1),
  };
}

export function RangeErrorMessage({ retry }: { retry: () => void }) {
  const { t } = useLang();
  return (
    <div role="alert" className="rounded-xl border border-danger/40 p-3">
      {t.focus.rangeError}
      <button type="button" className="ml-2 underline" onClick={retry}>
        {t.focus.retry}
      </button>
    </div>
  );
}

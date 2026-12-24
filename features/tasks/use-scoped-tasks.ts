"use client";
import { useEffect, useState } from "react";
import { toast } from "@heroui/react";
import type { Task } from "@/lib/types";
import type { Filters } from "@/lib/task-page";
import { loadScope } from "@/actions/pages";
import { useLang } from "@/components/language";

const empty: Task[] = [];
// Reconcile a server-rendered window with browser midnight, month navigation or a newly opened selector.
export function useScopedTasks(initial: Task[] = empty, initialKey: string, key: string, filters: Filters) {
  const [state, setState] = useState<{ initial: Task[]; key: string; tasks: Task[] }>();
  const serialized = JSON.stringify(filters);
  const { t } = useLang();
  useEffect(() => {
    if (initialKey === key) return;
    let live = true;
    loadScope(JSON.parse(serialized))
      .then((tasks) => {
        if (live) setState({ initial, key, tasks });
      })
      .catch(() => {
        if (live) toast.danger(t.task.saveFail);
      });
    return () => {
      live = false;
    };
  }, [initial, initialKey, key, serialized, t.task.saveFail]);
  if (initialKey === key) return initial;
  return state?.initial === initial && state.key === key ? state.tasks : empty;
}

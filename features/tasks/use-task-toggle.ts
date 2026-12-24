"use client";
import { useContinuation } from "@/features/focus/use-continuation";
import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@heroui/react";
import { setTaskStatus, setTodayChecklistItem } from "@/actions/tasks";
import { useLang } from "@/components/language";
import type { Task, ChecklistItem } from "@/lib/types";

export function useTaskToggle(task: Task, item?: ChecklistItem) {
  const { lang, t } = useLang();
  const router = useRouter();
  const advance = useContinuation();
  const [pending, start] = useTransition();
  const [done, optimistic] = useOptimistic(item?.done ?? task.status === "completed");
  function toggle(onNext?: (next: { id: string; title: string }) => void) {
    if (pending) return;
    start(async () => {
      optimistic(!done);
      try {
        const save = async (value: boolean, version: string, expected?: string) =>
          item
            ? setTodayChecklistItem(task.id, item.id, value, version)
            : setTaskStatus(task.id, value, expected, version);
        const result = await save(
          !done,
          task.updated_at,
          done ? (task.completed_at ?? undefined) : undefined,
        );
        if (!result.ok) {
          toast.danger(result.error === "conflict" ? t.task.editConflict : t.task.saveFail);
          router.refresh();
          return;
        }
        if ("next" in result && result.next) onNext?.(result.next as { id: string; title: string });
        const row = result.data as Task;
        if (!item && !done && row.completed_at) await advance(task.id, row.completed_at);
        const notice = toast.success(
          item
            ? lang === "es"
              ? "Paso actualizado"
              : "Step updated"
            : done
              ? lang === "es"
                ? "Tarea reabierta"
                : "Task reopened"
              : lang === "es"
                ? "Tarea completada"
                : "Task completed",
          {
            timeout: 8000,
            actionProps: {
              children: lang === "es" ? "Deshacer" : "Undo",
              onPress: async () => {
                toast.close(notice);
                try {
                  const undo = await save(done, row.updated_at, row.completed_at ?? undefined);
                  if (!undo.ok) {
                    toast.danger(undo.error === "conflict" ? t.task.editConflict : t.task.saveFail);
                    router.refresh();
                  }
                } catch {
                  toast.danger(t.task.saveFail);
                  router.refresh();
                }
              },
            },
          },
        );
      } catch {
        toast.danger(t.task.saveFail);
        router.refresh();
      }
    });
  }
  return { pending, done, toggle };
}

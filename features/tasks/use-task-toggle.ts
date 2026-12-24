"use client";
import { useFocus } from "@/features/focus/context";
import { useContinuation } from "@/features/focus/use-continuation";
import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@heroui/react";
import { setTaskStatus, setTodayChecklistItem } from "@/actions/tasks";
import { useLang } from "@/components/language";
import type { Task, ChecklistItem } from "@/lib/types";

export function useTaskToggle(task: Task, item?: ChecklistItem) {
  const mutate = useTaskMutation();
  const [pending, start] = useTransition();
  const [done, optimistic] = useOptimistic(item?.done ?? task.status === "completed");
  function toggle(onNext?: (next: { id: string; title: string }) => void) {
    if (pending) return;
    start(async () => {
      optimistic(!done);
      await mutate(task, item, onNext);
    });
  }
  return { pending, done, toggle };
}

export function useTaskMutation() {
  const { t } = useLang();
  const router = useRouter();
  const advance = useContinuation();
  const { active, refresh } = useFocus();
  return async (task: Task, item?: ChecklistItem, onNext?: (next: { id: string; title: string }) => void) => {
    const done = item?.done ?? task.status === "completed";
    try {
      const save = async (value: boolean, version: string, expected?: string) =>
        item
          ? setTodayChecklistItem(task.id, item.id, value, version)
          : setTaskStatus(task.id, value, expected, version);
      const result = await save(!done, task.updated_at, done ? (task.completed_at ?? undefined) : undefined);
      if (!result.ok) {
        toast.danger(result.error === "conflict" ? t.task.editConflict : t.task.saveFail);
        router.refresh();
        return false;
      }
      if ("next" in result && result.next) onNext?.(result.next as { id: string; title: string });
      const row = result.data as Task;
      if (!item && !done && row.completed_at) await advance(task.id, row.completed_at);
      else if (active?.session.task_id === task.id) await refresh();
      const notice = toast.success(
        item ? t.interaction.stepUpdated : done ? t.interaction.reopened : t.interaction.taskDone,
        {
          timeout: 8000,
          actionProps: {
            children: t.interaction.undo,
            onPress: async () => {
              toast.close(notice);
              try {
                const undo = await save(done, row.updated_at, row.completed_at ?? undefined);
                if (undo.ok && active?.session.task_id === task.id) await refresh();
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
      return true;
    } catch {
      toast.danger(t.task.saveFail);
      router.refresh();
      return false;
    }
  };
}

"use client";

import { useTransition } from "react";
import { toast } from "@heroui/react";
import { moveTaskList, reorderTasks } from "@/actions/tasks";
import { useLang } from "@/components/language";
import { canMove } from "@/lib/task-filters";
import type { SortOption, Task, TaskList } from "@/lib/types";

export function MoveControls({
  rows,
  index,
  sort,
  lists,
}: {
  rows: Task[];
  index: number;
  sort: SortOption;
  lists?: TaskList[];
}) {
  const { t } = useLang();
  const [pending, start] = useTransition();
  const source = rows[index];
  const canChangeList = lists && (lists.length > 0 || source.list_id);
  if (!canChangeList && !canMove(source, rows[index - 1], sort) && !canMove(source, rows[index + 1], sort))
    return null;

  function move(delta: number) {
    const target = rows[index + delta];
    if (pending || !canMove(source, target, sort)) return;
    start(async () => {
      const result = await reorderTasks(
        { id: source.id, updated_at: source.updated_at },
        { id: target.id, updated_at: target.updated_at },
        delta > 0,
        sort,
      ).catch(() => null);
      if (!result?.ok) toast.danger(result?.error === "conflict" ? t.task.editConflict : t.task.saveFail);
    });
  }

  return (
    <div className="flex items-center justify-end gap-1">
      {canChangeList && (
        <select
          className="mr-auto h-10 max-w-[55%] truncate rounded-lg bg-surface px-2 text-xs text-muted"
          disabled={pending}
          aria-label={t.interaction.moveList + " " + source.title}
          value={source.list_id ?? ""}
          onChange={(event) => {
            const id = event.currentTarget.value || null;
            start(async () => {
              const result = await moveTaskList(source.id, id, source.updated_at).catch(() => null);
              if (!result?.ok)
                toast.danger(result?.error === "conflict" ? t.task.editConflict : t.task.saveFail);
            });
          }}
        >
          <option value="">{t.task.noList}</option>
          {lists.map((list) => (
            <option key={list.id} value={list.id}>
              {list.name}
            </option>
          ))}
        </select>
      )}
      {[-1, 1].map((delta) => (
        <button
          type="button"
          key={delta}
          disabled={pending || !canMove(source, rows[index + delta], sort)}
          className="min-h-10 min-w-10 rounded-lg text-muted hover:bg-accent/10 disabled:opacity-30"
          aria-label={(delta === 1 ? t.interaction.down : t.interaction.up) + source.title}
          onClick={() => move(delta)}
        >
          {delta === 1 ? "↓" : "↑"}
        </button>
      ))}
    </div>
  );
}

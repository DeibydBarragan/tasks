"use client";
import { MoveControls } from "./move-controls";
import { useMemo, useState, useTransition } from "react";
import { CalendarCheck2, LoaderCircle } from "lucide-react";
import { toast } from "@heroui/react";
import { TaskCard } from "@/features/tasks/task-card";
import { canMove } from "@/lib/task-filters";
import { useLang } from "@/components/language";
import { Stagger, StaggerItem } from "@/components/ui/animated";
import type { SortOption, Task, TaskList } from "@/lib/types";
import { reorderTasks } from "@/actions/tasks";

function useTaskMaps(lists: TaskList[], tasks: Task[]) {
  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const listById = useMemo(() => new Map(lists.map((l) => [l.id, l])), [lists]);
  return { byId, listById };
}

export function TaskListGroup({
  tasks,
  lists,
  allTasks,
  sortable,
  onMoveToToday,
  onMoveToTomorrow,
  onFocus,
  onToggleStatus,
  statusPending,
  hideFocusAction,
  movingTaskIds,
}: {
  tasks: Task[];
  lists: TaskList[];
  allTasks?: Task[];
  sortable?: { sort: SortOption };
  onMoveToToday?: (taskId: string) => void;
  onMoveToTomorrow?: (taskId: string) => void;
  onFocus?: (taskId: string) => void;
  onToggleStatus?: (task: Task) => void;
  statusPending?: boolean;
  hideFocusAction?: boolean;
  movingTaskIds?: Set<string>;
}) {
  const { t } = useLang();
  const labels = t.interaction;
  const moveToTodayLabel = t.today.moveToToday;
  const { byId, listById } = useTaskMaps(lists, allTasks ?? tasks);
  const context = allTasks ?? tasks;
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [overAfter, setOverAfter] = useState(false);
  const [, startTransition] = useTransition();

  function resetDrag() {
    setDragId(null);
    setOverId(null);
    setOverAfter(false);
  }

  function move(source: Task, anchor: Task | undefined, after: boolean) {
    if (!sortable || !anchor || !canMove(source, anchor, sortable.sort))
      return toast.danger(t.errors.orderConflict);
    startTransition(async () => {
      const res = await reorderTasks(
        { id: source.id, updated_at: source.updated_at },
        { id: anchor.id, updated_at: anchor.updated_at },
        after,
        sortable.sort,
      );
      if (res.error) toast.danger(t.errors.orderConflict);
    });
  }

  function handleDrop(targetId: string, after: boolean) {
    if (!sortable || !dragId || dragId === targetId) {
      resetDrag();
      return;
    }
    const ids = tasks.map((t) => t.id).filter((id) => id !== dragId);
    const idx = ids.indexOf(targetId) + (after ? 1 : 0);
    ids.splice(idx, 0, dragId);
    const moved = ids.some((id, i) => tasks[i]?.id !== id);
    resetDrag();
    if (!moved) return;
    const source = byId.get(dragId);
    if (source) move(source, byId.get(targetId), after);
  }

  if (tasks.length === 0) return null;
  return (
    <Stagger className="flex flex-col gap-2.5">
      {tasks.map((t, index) => (
        <StaggerItem key={t.id}>
          {overId === t.id && !overAfter && (
            <div aria-hidden className="h-0.5 -my-1 rounded-full bg-accent" />
          )}
          <div
            draggable={
              !!sortable &&
              (canMove(t, tasks[index - 1], sortable.sort) || canMove(t, tasks[index + 1], sortable.sort))
            }
            onKeyDown={(e) => {
              if (!sortable || !e.altKey || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
              e.preventDefault();
              const after = e.key === "ArrowDown";
              move(t, tasks[index + (after ? 1 : -1)], after);
            }}
            onDragStart={(e) => {
              if (!sortable) return;
              e.dataTransfer.setData("text/task-id", t.id);
              e.dataTransfer.effectAllowed = "move";
              setDragId(t.id);
            }}
            onDragOver={(e) => {
              if (!sortable || !dragId || dragId === t.id) return;
              e.preventDefault();
              const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
              setOverId(t.id);
              setOverAfter(e.clientY > rect.top + rect.height / 2);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const rect = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
              handleDrop(t.id, e.clientY > rect.top + rect.height / 2);
            }}
            onDragEnd={resetDrag}
            className={sortable ? "cursor-grab active:cursor-grabbing" : undefined}
          >
            <TaskCard
              task={t}
              list={t.list_id ? (listById.get(t.list_id) ?? null) : null}
              lists={lists}
              tasks={context}
              actionsLayout={onFocus || onMoveToTomorrow ? "bottom" : "side"}
              hideFocusAction={hideFocusAction}
              onToggleStatus={onToggleStatus}
              statusPending={statusPending}
              nextTitle={t.next_task_id ? byId.get(t.next_task_id)?.title : null}
              extraActions={
                onMoveToToday ? (
                  <button
                    type="button"
                    aria-label={`${moveToTodayLabel}: ${t.title}`}
                    title={moveToTodayLabel}
                    disabled={movingTaskIds?.has(t.id)}
                    onClick={() => onMoveToToday(t.id)}
                    className="flex h-8 items-center gap-1 rounded-xl px-2 text-[11px] font-medium text-muted hover:bg-accent/15 hover:text-accent disabled:opacity-50"
                  >
                    {movingTaskIds?.has(t.id) ? (
                      <LoaderCircle size={14} className="animate-spin" />
                    ) : (
                      <CalendarCheck2 size={14} />
                    )}
                    {moveToTodayLabel}
                  </button>
                ) : onFocus || onMoveToTomorrow ? (
                  <div className="flex gap-2" onClick={(event) => event.stopPropagation()}>
                    {onFocus && t.status === "pending" && (
                      <button
                        type="button"
                        aria-label={`${labels.choose}: ${t.title}`}
                        title={labels.chooseTitle}
                        className="rounded px-2 py-2 text-xs text-accent focus-visible:outline-2 focus-visible:outline-accent"
                        onClick={() => onFocus(t.id)}
                      >
                        {labels.choose}
                      </button>
                    )}
                    {onMoveToTomorrow && t.status === "pending" && (
                      <button
                        type="button"
                        disabled={statusPending}
                        aria-label={`${labels.moveTomorrow}: ${t.title}`}
                        className="rounded px-2 py-2 text-xs text-muted focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
                        onClick={() => onMoveToTomorrow(t.id)}
                      >
                        {labels.tomorrow}
                      </button>
                    )}
                  </div>
                ) : undefined
              }
            />
          </div>
          {sortable && <MoveControls rows={tasks} index={index} sort={sortable.sort} />}
          {overId === t.id && overAfter && <div aria-hidden className="h-0.5 -my-1 rounded-full bg-accent" />}
        </StaggerItem>
      ))}
    </Stagger>
  );
}

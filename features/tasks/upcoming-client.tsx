"use client";
import { Capacity, PlannerLink, useCapacity } from "@/features/planning/capacity";
import { taskDays } from "@/lib/schedule";

import { Timer } from "lucide-react";

import { useMemo, useState } from "react";
import { TaskToolbar } from "@/features/tasks/task-toolbar";
import { TaskFormModal } from "@/features/tasks/task-form-modal";
import { TaskListGroup } from "@/features/tasks/task-list-group";
import { TaskKanban } from "@/features/tasks/task-kanban";
import { TaskChainTrack } from "@/features/chains/task-chain-track";
import { useScopedTasks } from "@/features/tasks/use-scoped-tasks";
import { useProfileDay } from "@/components/use-today";
import { ListPills } from "@/features/lists/list-pills";
import { ViewSwitch } from "@/features/tasks/view-switch";
import { useViewMode } from "@/features/tasks/use-view-mode";
import { useLang } from "@/components/language";
import { FadeIn } from "@/components/ui/animated";
import type { SortOption, Task, TaskList } from "@/lib/types";
import { selectTasks, filterByList } from "@/lib/task-filters";
import { buildTaskChains } from "@/lib/chains";
import { addDaysISO, shortDateLabel, formatHours } from "@/lib/dates";

export function UpcomingClient({
  lists,
  tasks: initial,
  today: serverToday,
}: {
  lists: TaskList[];
  tasks: Task[];
  today: string;
}) {
  const { lang, t } = useLang();
  const today = useProfileDay();
  const capacityDays = Array.from({ length: 7 }, (_, i) => addDaysISO(today, i + 1));
  const capacity = useCapacity(capacityDays, initial);
  const tasks = useScopedTasks(initial, serverToday, today, {
    from: addDaysISO(today, 1),
    to: addDaysISO(today, 7),
    context: true,
  });
  const [query, setQuery] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [sort, setSort] = useState<SortOption>("due_date");
  const [viewMode, setViewMode] = useViewMode("tasks-proximos-view");
  const [listId, setListId] = useState<string | "all">("all");

  const pillScope = useMemo(
    () =>
      selectTasks(tasks, {
        from: addDaysISO(today, 1),
        to: addDaysISO(today, 7),
        q: query,
        sort,
      }),
    [tasks, today, query, sort],
  );
  const days = useMemo(() => {
    const out: { iso: string; label: string; tasks: Task[] }[] = [];
    for (let i = 1; i <= 7; i++) {
      const iso = addDaysISO(today, i);
      const rows = pillScope.filter(
        (task) => taskDays(task).includes(iso) && (showCompleted || task.status === "pending"),
      );
      if (rows.length || !query) out.push({ iso, label: shortDateLabel(iso, today, lang), tasks: rows });
    }
    return out;
  }, [pillScope, today, query, showCompleted, lang]);

  const shownDays = useMemo(
    () =>
      listId === "all"
        ? days
        : days
            .map((d) => ({ ...d, tasks: filterByList(d.tasks, listId) }))
            .filter((d) => d.tasks.length > 0 || !query),
    [days, listId, query],
  );

  const selected = useMemo(
    () => [...new Map(shownDays.flatMap((day) => day.tasks).map((task) => [task.id, task])).values()],
    [shownDays],
  );
  const selectedIds = useMemo(() => new Set(selected.map((t) => t.id)), [selected]);
  const total = selected.filter((t) => t.status === "pending").length;
  const weekChains = useMemo(
    () => buildTaskChains(tasks).filter((c) => c.tasks.some((t) => selectedIds.has(t.id))),
    [tasks, selectedIds],
  );
  const chained = new Set(weekChains.flatMap((c) => c.tasks.map((t) => t.id)));
  const weekStandalone = selected.filter((t) => !chained.has(t.id));
  const isInWeekScope = (t: Task) => selectedIds.has(t.id);
  return (
    <div className="flex flex-col gap-5">
      <FadeIn>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-balance">{t.upcoming.title}</h1>
            <p className="mt-1 text-sm text-muted">
              {total === 0
                ? t.upcoming.emptyWeek
                : `${total} ${total === 1 ? t.upcoming.taskSing : t.upcoming.taskPl} ${t.upcoming.coming}`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <PlannerLink day={capacityDays[0]} />
            <ViewSwitch mode={viewMode} onChange={setViewMode} />
            <TaskFormModal lists={lists} tasks={tasks} defaultScheduledDate={addDaysISO(today, 1)} />
          </div>
        </div>
      </FadeIn>

      {capacity ? (
        <div className="flex overflow-x-auto gap-3 py-2">
          {capacityDays.map((day) => (
            <div key={day} className="min-w-28 flex-1">
              <p className="text-xs font-semibold mb-1">{shortDateLabel(day, today, lang)}</p>
              <Capacity load={capacity[day]} />
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted">{capacity === null ? t.focus.rangeError : t.planning.loading}</p>
      )}
      <FadeIn delay={0.03}>
        <TaskToolbar
          query={query}
          onQuery={setQuery}
          showCompleted={showCompleted}
          onShowCompleted={setShowCompleted}
          sort={sort}
          onSort={setSort}
        />
      </FadeIn>

      <FadeIn delay={0.04}>
        <ListPills lists={lists} tasks={pillScope} value={listId} onChange={setListId} />
      </FadeIn>

      {viewMode === "kanban" ? (
        <TaskKanban allTasks={tasks} lists={lists} tasks={selected} sort={sort} />
      ) : viewMode === "chain" ? (
        <TaskChainTrack
          chains={weekChains}
          standalone={weekStandalone}
          lists={lists}
          tasks={tasks}
          isInScope={isInWeekScope}
          showCompleted={showCompleted}
        />
      ) : shownDays.every((d) => d.tasks.length === 0) ? (
        <div className="rounded-2xl border border-border bg-surface p-8 text-center">
          <p className="text-4xl" aria-hidden>
            ○
          </p>
          <p className="mt-2 font-medium">{t.upcoming.empty}</p>
          <p className="mt-1 text-sm text-muted">{t.upcoming.emptyHint}</p>
        </div>
      ) : (
        shownDays.map((d) => {
          const dayTotal = d.tasks.reduce(
            (acc, t) => acc + (t.scheduled_date === d.iso ? (t.estimated_hours ?? 0) : 0),
            0,
          );
          const hasEstimate = d.tasks.some((t) => t.scheduled_date === d.iso && t.estimated_hours != null);
          return d.tasks.length === 0 ? null : (
            <section key={d.iso} className="flex flex-col gap-2.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground capitalize">
                {d.label}
                <span className="text-[11px] font-normal text-muted tabular-nums">
                  ({d.tasks.filter((t) => t.status !== "completed").length})
                </span>
                {hasEstimate && (
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-normal text-muted tabular-nums normal-case"
                    title={t.chains.totalTime}
                  >
                    <Timer size={11} />
                    {formatHours(dayTotal, lang)}
                  </span>
                )}
              </h2>
              <TaskListGroup tasks={d.tasks} lists={lists} allTasks={tasks} sortable={{ sort }} />
            </section>
          );
        })
      )}
    </div>
  );
}

"use client";

import { useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarCheck2, ListTodo, LoaderCircle, Play, Square, Timer } from "lucide-react";
import { toast } from "@heroui/react";
import { TaskToolbar } from "@/features/tasks/task-toolbar";
import { ListPills } from "@/features/lists/list-pills";
import { TaskFormModal } from "@/features/tasks/task-form-modal";
import { TaskListGroup } from "@/features/tasks/task-list-group";
import { useScopedTasks } from "@/features/tasks/use-scoped-tasks";
import { todaySection, taskDays } from "@/lib/schedule";
import { useProfileClock, useProfileDay } from "@/components/use-today";
import { useLang } from "@/components/language";
import { FadeIn } from "@/components/ui/animated";
import type { SortOption, Task, TaskList } from "@/lib/types";
import { applyTaskFilters, sortTasks } from "@/lib/task-filters";
import { moveOverdueTasksToToday, moveTodayTaskToTomorrow } from "@/actions/tasks";
import { longDateLabel } from "@/lib/dates";
import { GlassModal } from "@/components/ui/glass-modal";
import { ClockLabel } from "@/features/focus/clock";
import { useFocus } from "@/features/focus/focus-provider";
import { useTaskMutation } from "@/features/tasks/use-task-toggle";
import { dailyProgress } from "@/features/tasks/daily-progress";
import { startFocus } from "@/actions/focus";

export function TodayClient({
  lists,
  tasks: initial,
  today: serverToday,
  userId,
}: {
  lists: TaskList[];
  tasks: Task[];
  today: string;
  userId: string;
}) {
  const { lang, t } = useLang();
  const router = useRouter();
  const {
    active: activeFocus,
    refresh: refreshFocus,
    setFocusExpanded,
    setProgress,
    stop: stopFocusSession,
    stopping: stoppingFocus,
  } = useFocus();
  const today = useProfileDay();
  const clock = useProfileClock();
  const tasks = useScopedTasks(initial, serverToday, today, { today, context: true });
  const [query, setQuery] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [sort, setSort] = useState<SortOption>("priority");
  const [listId, setListId] = useState<string | "all">("all");
  const [movingTaskIds, setMovingTaskIds] = useState<Set<string>>(new Set());
  const [movingAll, setMovingAll] = useState(false);
  const [isMoving, startMoving] = useTransition();
  const [focusId, setFocusId] = useState<string | null>(null);
  const [stepPending, startStep] = useTransition();
  const [actionPending, startAction] = useTransition();
  const [taskPickerOpen, setTaskPickerOpen] = useState(false);
  const mutate = useTaskMutation();
  const [focusStarting, setFocusStarting] = useState(false);
  const [optimisticTasks, updateOptimisticTasks] = useOptimistic(
    tasks,
    (current, change: { id: string; status?: Task["status"]; itemId?: string; done?: boolean }) =>
      current.map((task) =>
        task.id !== change.id
          ? task
          : {
              ...task,
              status: change.status ?? task.status,
              checklist: change.itemId
                ? (task.checklist ?? []).map((item) =>
                    item.id === change.itemId ? { ...item, done: change.done ?? item.done } : item,
                  )
                : task.checklist,
            },
      ),
  );
  const focusKey = `tasks-today-focus:${userId}:${today}`;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        setFocusId(window.localStorage.getItem(focusKey));
      } catch {
        setFocusId(null);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [focusKey]);

  async function beginFocusSession(taskId: string) {
    setFocusStarting(true);
    const formData = new FormData();
    formData.set("task_id", taskId);
    try {
      const result = await startFocus(formData);
      if (result?.error) {
        toast.danger(t.focus.startFail);
        return false;
      }
      await refreshFocus();
      return true;
    } catch {
      toast.danger(t.focus.startFail);
      return false;
    } finally {
      setFocusStarting(false);
    }
  }

  async function enterFocusMode() {
    if (!focusTask || focusStarting) return;
    chooseFocus(focusTask.id);
    if (document.fullscreenEnabled && !document.fullscreenElement)
      void document.documentElement.requestFullscreen().catch(() => {});
    if (activeFocus?.session.task_id === focusTask.id || (await beginFocusSession(focusTask.id)))
      setFocusExpanded(true);
    else if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  }

  function chooseFocus(id: string) {
    setFocusId(id);
    try {
      window.localStorage.setItem(focusKey, id);
    } catch {
      /* Storage is optional. */
    }
  }

  function clearFocus() {
    setFocusId(null);
    try {
      window.localStorage.removeItem(focusKey);
    } catch {
      /* Storage is optional. */
    }
  }

  function changeStep(task: Task, itemId: string, done: boolean) {
    const item = task.checklist.find((step) => step.id === itemId);
    if (!item || item.done === done || actionPending || stepPending) return;
    startStep(async () => {
      updateOptimisticTasks({ id: task.id, itemId, done });
      await mutate(task, item);
    });
  }

  function finishTask(id: string) {
    const task = tasks.find((row) => row.id === id) ?? activeFocus?.task;
    if (task?.id === id && task.status === "pending") changeTaskStatus(task);
  }

  function changeTaskStatus(task: Task) {
    if (actionPending || stepPending) return;
    startAction(async () => {
      const status = task.status === "pending" ? "completed" : "pending";
      updateOptimisticTasks({ id: task.id, status });
      const ok = await mutate(task, undefined, (next) =>
        toast.success(t.task.nextSuggested + " " + next.title),
      );
      if (ok && status === "completed" && focusId === task.id) clearFocus();
    });
  }

  function moveTomorrow(id: string) {
    if (actionPending || stepPending) return;
    startAction(async () => {
      try {
        const task = optimisticTasks.find((t) => t.id === id);
        if (!task) return;
        const result = await moveTodayTaskToTomorrow(id, today, task.updated_at);
        if (result.error) {
          toast.danger(t.push.saveFail);
          router.refresh();
        } else if (focusId === id) clearFocus();
      } catch {
        toast.danger(t.push.saveFail);
      }
    });
  }

  function moveTasksToToday(taskIds: string[]) {
    if (taskIds.length === 0 || isMoving) return;
    setMovingTaskIds((current) => new Set([...current, ...taskIds]));
    startMoving(async () => {
      try {
        const result = await moveOverdueTasksToToday(taskIds, today);
        if (!result.ok) {
          toast.danger(t.push.saveFail);
        } else if (result.count > 0) {
          toast.success(t.today.movedToToday);
        }
      } catch {
        toast.danger(t.push.saveFail);
      } finally {
        setMovingTaskIds((current) => {
          const next = new Set(current);
          taskIds.forEach((id) => next.delete(id));
          return next;
        });
        setMovingAll(false);
      }
    });
  }

  const overdueAll = useMemo(
    () =>
      applyTaskFilters(
        optimisticTasks.filter((t) => todaySection(t, today, clock) === "overdue"),
        { query, showCompleted: true, sort, lang },
      ),
    [optimisticTasks, today, clock, query, sort, lang],
  );

  const todayAll = useMemo(
    () =>
      applyTaskFilters(
        optimisticTasks.filter((t) => todaySection(t, today, clock) === "today"),
        { query, showCompleted: true, sort, lang },
      ),
    [optimisticTasks, today, clock, query, sort, lang],
  );

  const missedAll = applyTaskFilters(
    optimisticTasks.filter((t) => todaySection(t, today, clock) === "latePlan"),
    { query, showCompleted: false, sort, lang },
  );
  const missed = missedAll.filter(
    (t) => listId === "all" || t.list_id === listId || (listId === "none" && !t.list_id),
  );
  const pillScope = [...overdueAll, ...todayAll, ...missedAll];

  const overdue = useMemo(
    () =>
      (showCompleted ? overdueAll : overdueAll.filter((t) => t.status !== "completed")).filter(
        (t) => listId === "all" || t.list_id === listId || (listId === "none" && !t.list_id),
      ),
    [overdueAll, listId, showCompleted],
  );

  const todayTasks = useMemo(
    () =>
      (showCompleted ? todayAll : todayAll.filter((t) => t.status !== "completed")).filter(
        (t) => listId === "all" || t.list_id === listId || (listId === "none" && !t.list_id),
      ),
    [todayAll, listId, showCompleted],
  );

  const pendingToday = todayTasks.filter((t) => t.status !== "completed").length;
  const visiblePending = todayTasks.filter((task) => task.status !== "completed");
  const visibleCompleted = todayAll.filter(
    (task) =>
      task.status === "completed" &&
      (listId === "all" || task.list_id === listId || (listId === "none" && !task.list_id)),
  );
  const scheduled = useMemo(
    () => optimisticTasks.filter((task) => taskDays(task).includes(today)),
    [optimisticTasks, today],
  );
  const progressTasks = useMemo(() => sortTasks(scheduled, sort), [scheduled, sort]);
  const focusCandidates = applyTaskFilters(scheduled, {
    query: "",
    showCompleted: true,
    sort: "priority",
    lang,
  });
  const totalPendingToday = optimisticTasks.filter(
    (task) => task.status !== "completed" && todaySection(task, today, clock),
  ).length;
  const { completedCount, taskProgress, progressPercent } = dailyProgress(progressTasks);

  const focusTask =
    activeFocus && !activeFocus.task
      ? undefined
      : activeFocus?.task
        ? (optimisticTasks.find((t) => t.id === activeFocus.task?.id) ?? activeFocus.task)
        : (focusCandidates.find((task) => task.id === focusId && task.status !== "completed") ??
          focusCandidates.find((task) => task.status !== "completed"));
  const dateLabel = longDateLabel(today, lang);

  useEffect(() => {
    setProgress(progressPercent);
    return () => setProgress(null);
  }, [progressPercent, setProgress]);

  return (
    <div className="flex flex-col gap-5">
      {
        <FadeIn>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-balance">{t.today.title}</h1>
              <p className="mt-1 text-sm text-muted capitalize">{dateLabel}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTaskPickerOpen(true)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium transition-colors hover:border-accent/50 hover:text-accent"
              >
                <ListTodo size={16} />
                {t.interaction.viewAll.replace("{n}", String(totalPendingToday))}
              </button>
              <TaskFormModal lists={lists} tasks={tasks} defaultScheduledDate={today} />
            </div>
          </div>
        </FadeIn>
      }

      <section
        className="rounded-2xl border border-border bg-surface p-4 sm:p-5"
        aria-label={t.interaction.todayProgress}
      >
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-semibold">{t.interaction.progress}</h2>
          <p className="text-sm tabular-nums text-muted" aria-live="polite">
            {t.interaction.summary
              .replace("{done}", String(completedCount))
              .replace("{n}", String(scheduled.length))}
          </p>
        </div>
        <p className="mt-1 text-sm text-muted">
          {t.interaction.mean} ·{" "}
          {new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 1 }).format(
            progressPercent / 100,
          )}
        </p>
        {taskProgress.length > 0 && taskProgress.length <= 8 ? (
          <div className="mt-3 flex gap-1.5" aria-hidden="true">
            {taskProgress.map((task) => (
              <span key={task.id} className="relative h-2 flex-1 overflow-hidden rounded-full bg-accent/15">
                <span
                  className="absolute inset-y-0 left-0 rounded-full bg-accent transition-[width] motion-reduce:transition-none"
                  style={{ width: `${task.value * 100}%` }}
                />
              </span>
            ))}
          </div>
        ) : (
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-accent/15" aria-hidden="true">
            <div
              className="h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        )}
      </section>

      {activeFocus && !activeFocus.task ? (
        <section className="rounded-3xl border border-border bg-surface p-6">
          <button
            type="button"
            className="rounded-xl px-3 py-2 font-semibold"
            onClick={() => setFocusExpanded(true)}
          >
            {t.focus.freeTitle} · <ClockLabel />
          </button>
        </section>
      ) : focusTask ? (
        <section
          className={`rounded-3xl border border-accent/30 bg-surface p-5 shadow-sm sm:p-7 ${activeFocus?.task ? "flex-1 flex flex-col justify-center" : ""}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-semibold text-accent">
              {lang === "es"
                ? activeFocus?.task
                  ? "En enfoque"
                  : "Siguiente tarea"
                : activeFocus?.task
                  ? "Focusing"
                  : "Next task"}
            </span>
            <button
              type="button"
              onClick={() => void enterFocusMode()}
              disabled={focusStarting}
              className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-border text-foreground transition-colors hover:border-accent/50 hover:bg-accent/10 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
              aria-label={
                lang === "es" ? `Iniciar enfoque: ${focusTask.title}` : `Start focus: ${focusTask.title}`
              }
              title={lang === "es" ? "Iniciar enfoque" : "Start focus"}
            >
              {<Play size={18} fill="currentColor" />}
            </button>
          </div>
          <h2
            className={`mt-6 font-semibold tracking-tight text-balance ${activeFocus?.task ? "text-4xl sm:text-6xl" : "text-2xl sm:text-3xl"}`}
          >
            {focusTask.title}
          </h2>
          {focusTask.checklist?.length > 0 && (
            <div className="mt-5 space-y-3">
              <p className="text-sm text-muted" aria-live="polite">
                {focusTask.checklist.filter((item) => item.done).length}/{focusTask.checklist.length}{" "}
                {t.interaction.steps}
              </p>
              {focusTask.checklist.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-3 rounded-xl bg-muted/5 px-3 py-2 text-sm"
                >
                  <input
                    className="accent-accent"
                    type="checkbox"
                    checked={item.done}
                    disabled={stepPending || actionPending}
                    onChange={() => changeStep(focusTask, item.id, !item.done)}
                  />
                  <span className={item.done ? "text-muted line-through" : ""}>{item.text}</span>
                </label>
              ))}
            </div>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-2">
            {focusTask.checklist?.find((item) => !item.done) && (
              <button
                type="button"
                disabled={actionPending || stepPending || focusStarting}
                onClick={() => {
                  const next = focusTask.checklist.find((item) => !item.done);
                  if (next) changeStep(focusTask, next.id, true);
                }}
                className="cursor-pointer rounded-xl border border-accent px-4 py-2.5 text-sm font-semibold text-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                {t.interaction.nextStep}
              </button>
            )}
            <button
              type="button"
              disabled={actionPending || stepPending || focusStarting}
              onClick={() => finishTask(focusTask.id)}
              className="cursor-pointer rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t.interaction.finish}
            </button>
            {activeFocus && (
              <div className="ml-auto flex flex-wrap items-center gap-2 rounded-xl bg-accent/10 px-4 py-3 text-base font-semibold tabular-nums text-accent">
                <Timer size={19} />
                <span>{activeFocus ? <ClockLabel /> : focusStarting ? "…" : "00:00"}</span>
                <a href="/enfoque/semana" className="ml-1 text-sm underline">
                  {t.interaction.viewFocus}
                </a>
                {
                  <button
                    type="button"
                    aria-label={t.interaction.stopFocus}
                    disabled={stoppingFocus}
                    onClick={() => stopFocusSession()}
                    className="ml-1 rounded-lg p-1.5 hover:bg-accent/10 disabled:opacity-50"
                  >
                    <Square size={14} fill="currentColor" />
                  </button>
                }
              </div>
            )}
          </div>
        </section>
      ) : (
        <section className="rounded-3xl border border-border bg-surface p-8 text-center">
          <p className="text-lg font-semibold">{t.interaction.empty}</p>
          <p className="mt-2 text-sm text-muted">{t.interaction.emptyHint}</p>
        </section>
      )}

      {overdue.length > 0 && (
        <section className="flex items-center justify-between gap-3 rounded-xl border border-danger/30 bg-surface p-4">
          <h2 className="font-semibold text-danger">
            {t.today.overdue} ({overdue.length})
          </h2>
          <button
            type="button"
            className="rounded-xl border border-border px-4 py-2"
            onClick={() => setTaskPickerOpen(true)}
          >
            {t.interaction.review}
          </button>
        </section>
      )}
      {
        <GlassModal
          isOpen={taskPickerOpen}
          onClose={() => setTaskPickerOpen(false)}
          title={t.interaction.picker}
          subtitle={t.interaction.pickerHint}
          icon={<ListTodo size={20} />}
          maxWidth="4xl"
        >
          <div className="flex flex-col gap-4">
            <details className="rounded-xl border border-border bg-surface p-3" open>
              <summary className="cursor-pointer text-sm font-semibold">
                {t.interaction.filter}
                {(query || listId !== "all" || sort !== "priority") && " •"}
              </summary>
              <div className="mt-3 flex flex-col gap-3">
                <TaskToolbar
                  query={query}
                  onQuery={setQuery}
                  showCompleted={showCompleted}
                  onShowCompleted={setShowCompleted}
                  sort={sort}
                  onSort={setSort}
                  hideCompletedToggle
                />
                <ListPills lists={lists} tasks={pillScope} value={listId} onChange={setListId} />
              </div>
            </details>
            <div className="flex flex-col gap-4">
              {overdue.length > 0 && (
                <details open className="rounded-xl border border-border bg-surface p-3">
                  <summary className="cursor-pointer text-sm font-semibold">
                    {t.today.overdue} ({overdue.length})
                  </summary>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold text-danger">
                      <AlertTriangle size={15} />
                      {t.today.overdue} ({overdue.length})
                    </h2>
                    <button
                      type="button"
                      disabled={movingAll || isMoving}
                      onClick={() => {
                        if (!window.confirm(t.interaction.moveAll.replace("{n}", String(overdue.length))))
                          return;
                        setMovingAll(true);
                        moveTasksToToday(overdue.map((task) => task.id));
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:border-accent/50 hover:text-accent disabled:opacity-50"
                    >
                      {movingAll ? (
                        <LoaderCircle size={14} className="animate-spin" />
                      ) : (
                        <CalendarCheck2 size={14} />
                      )}
                      {movingAll ? t.today.movingToToday : t.today.moveAllToToday}
                    </button>
                  </div>
                  <TaskListGroup
                    tasks={overdue}
                    lists={lists}
                    allTasks={tasks}
                    sortable={{ sort }}
                    hideFocusAction
                    onMoveToToday={(taskId) => moveTasksToToday([taskId])}
                    movingTaskIds={movingTaskIds}
                  />
                </details>
              )}

              {missed.length > 0 && (
                <section className="flex flex-col gap-2.5">
                  <h2 className="text-sm font-semibold">
                    {t.task.latePlan} ({missed.length})
                  </h2>
                  <TaskListGroup
                    tasks={missed}
                    lists={lists}
                    allTasks={tasks}
                    sortable={{ sort }}
                    hideFocusAction
                  />
                </section>
              )}
              <section className="flex flex-col gap-2.5">
                <h2 className="text-sm font-semibold text-foreground">
                  {t.today.ofToday} ({pendingToday} {pendingToday === 1 ? t.today.pending : t.today.pendingPl}
                  )
                </h2>
                {visiblePending.length === 0 ? (
                  <div className="rounded-2xl border border-border bg-surface p-8 text-center">
                    <p className="text-4xl" aria-hidden>
                      {query ? "∅" : "○"}
                    </p>
                    <p className="mt-2 font-medium">
                      {query || listId !== "all"
                        ? t.interaction.filteredEmpty
                        : scheduled.length > 0 && completedCount === scheduled.length
                          ? t.interaction.finished
                          : t.today.empty}
                    </p>
                    {(query || listId !== "all" || scheduled.length === 0) && (
                      <p className="mt-1 text-sm text-muted">
                        {query || listId !== "all" ? t.interaction.filterHint : t.today.emptyHint}
                      </p>
                    )}
                  </div>
                ) : (
                  <TaskListGroup
                    tasks={visiblePending}
                    lists={lists}
                    allTasks={tasks}
                    sortable={{ sort }}
                    hideFocusAction
                    onFocus={(id) => {
                      chooseFocus(id);
                      setTaskPickerOpen(false);
                    }}
                    onMoveToTomorrow={moveTomorrow}
                    onToggleStatus={changeTaskStatus}
                    statusPending={actionPending || stepPending}
                  />
                )}
              </section>
              {visibleCompleted.length > 0 && (
                <details className="rounded-xl border border-border bg-surface p-3">
                  <summary className="cursor-pointer text-sm font-semibold">
                    {t.interaction.completed} ({visibleCompleted.length})
                  </summary>
                  <div className="mt-3">
                    <TaskListGroup
                      tasks={visibleCompleted}
                      lists={lists}
                      allTasks={tasks}
                      onToggleStatus={changeTaskStatus}
                      statusPending={actionPending || stepPending}
                    />
                  </div>
                </details>
              )}
            </div>
          </div>
        </GlassModal>
      }
    </div>
  );
}

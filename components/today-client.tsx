"use client";

import { useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarCheck2, ListTodo, LoaderCircle, Minimize2, Play, Square, Timer } from "lucide-react";
import { toast } from "@heroui/react";
import { TaskToolbar } from "@/components/task-toolbar";
import { ListPills } from "@/components/list-pills";
import { TaskFormModal } from "@/components/task-form-modal";
import { TaskCard } from "@/components/task-card";
import {useScopedTasks} from "./use-scoped-tasks"
import { canMove } from "@/lib/task-filters";
import { useToday } from "@/components/use-today";
import { useLang } from "@/components/language";
import { FadeIn, Stagger, StaggerItem } from "@/components/animated";
import type { SortOption, Task, TaskList } from "@/lib/types";
import { applyTaskFilters, sortTasks } from "@/lib/task-filters";
import { moveOverdueTasksToToday, moveTodayTaskToTomorrow, reorderTasks, setTodayChecklistItem, setTodayTaskStatus } from "@/actions/tasks";
import { longDateLabel } from "@/lib/dates";
import { GlassModal } from "@/components/glass-modal";
import { formatElapsed, useFocus } from "@/components/focus-provider";
import { startFocus } from "@/actions/focus";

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
  const { t, lang } = useLang();
  const moveToTodayLabel = t.today.moveToToday;
  const { byId, listById } = useTaskMaps(lists, tasks);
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

  function move(source:Task,anchor:Task|undefined,after:boolean){
    if(!sortable||!anchor||!canMove(source,anchor,sortable.sort))return toast.danger(t.errors.orderConflict);
    startTransition(async()=>{
      const res=await reorderTasks({id:source.id,updated_at:source.updated_at},{id:anchor.id,updated_at:anchor.updated_at},after,sortable.sort);
      if(res.error)toast.danger(t.errors.orderConflict);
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
    const source=byId.get(dragId);
    if(source)move(source,byId.get(targetId),after);
  }

  if (tasks.length === 0) return null;
  return (
    <Stagger className="flex flex-col gap-2.5">
      {tasks.map((t,index) => (
        <StaggerItem key={t.id}>
          {overId === t.id && !overAfter && (
            <div aria-hidden className="h-0.5 -my-1 rounded-full bg-accent" />
          )}
          <div
            draggable={!!sortable && (canMove(t,tasks[index-1],sortable.sort)||canMove(t,tasks[index+1],sortable.sort))}
            onKeyDown={e=>{
              if(!sortable||!e.altKey||!["ArrowUp","ArrowDown"].includes(e.key))return;
              e.preventDefault();
              const after=e.key==="ArrowDown";
              move(t,tasks[index+(after?1:-1)],after);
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
              extraActions={onMoveToToday ? (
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
                  {onFocus && t.status === "pending" && <button type="button" aria-label={`${lang === "es" ? "Elegir como actual" : "Set as current"}: ${t.title}`} title={lang === "es" ? "Elegir como tarea actual" : "Set as the current task"} className="rounded px-2 py-2 text-xs text-accent focus-visible:outline-2 focus-visible:outline-accent" onClick={() => onFocus(t.id)}>{lang === "es" ? "Elegir como actual" : "Set as current"}</button>}
                  {onMoveToTomorrow && t.status === "pending" && <button type="button" disabled={statusPending} aria-label={`${lang === "es" ? "Mover a mañana" : "Move to tomorrow"}: ${t.title}`} className="rounded px-2 py-2 text-xs text-muted focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50" onClick={() => onMoveToTomorrow(t.id)}>{lang === "es" ? "Mañana" : "Tomorrow"}</button>}
                </div>
              ) : undefined}
            />
          </div>
          {sortable?.sort==="manual"&&tasks.length>1&&<div className="flex justify-end gap-2">
            {[-1,1].map(delta=><button key={delta} type="button" className="min-h-10 min-w-10 rounded-lg text-muted hover:bg-accent/10 disabled:opacity-30" disabled={!canMove(t,tasks[index+delta],sortable.sort)} aria-label={(delta===1?(lang==="es"?"Bajar ":"Move down "):(lang==="es"?"Subir ":"Move up "))+t.title} onClick={()=>move(t,tasks[index+delta],delta===1)}>{delta===1?"↓":"↑"}</button>)}
          </div>}
          {overId === t.id && overAfter && (
            <div aria-hidden className="h-0.5 -my-1 rounded-full bg-accent" />
          )}
        </StaggerItem>
      ))}
    </Stagger>
  );
}

export function TodayClient({
  lists,
  tasks:initial,
  today: serverToday, zone,
  userId,
}: {
  lists: TaskList[];
  tasks: Task[];
  today: string; zone: string;
  userId: string;
}) {
  const { lang, t } = useLang();
  const router = useRouter();
  const { active: activeFocus, refresh: refreshFocus, setCompactMode, setFocusedTask, stop: stopFocusSession, stopping: stoppingFocus } = useFocus();
  const activeSessionId = activeFocus?.session.id ?? null;
  const today = useToday(serverToday,zone);
 const tasks=useScopedTasks(initial,serverToday,today,{today,context:true});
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
  const [focusMode, setFocusMode] = useState(false);
  const [focusStarting, setFocusStarting] = useState(false);
  const [nowMs, setNowMs] = useState(0);
  const [optimisticTasks, updateOptimisticTasks] = useOptimistic(tasks, (current, change: { id: string; status?: Task["status"]; itemId?: string; done?: boolean }) => current.map((task) => task.id !== change.id ? task : {
    ...task,
    status: change.status ?? task.status,
    checklist: change.itemId ? (task.checklist ?? []).map((item) => item.id === change.itemId ? { ...item, done: change.done ?? item.done } : item) : task.checklist,
  }));
  const focusKey = `tasks-today-focus:${userId}:${today}`;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try { setFocusId(window.localStorage.getItem(focusKey)); } catch { setFocusId(null); }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [focusKey]);

  useEffect(() => {
    if (!activeSessionId) return;
    const initialTick = window.setTimeout(() => setNowMs(Date.now()), 0);
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      window.clearTimeout(initialTick);
      window.clearInterval(timer);
    };
  }, [activeSessionId]);

  useEffect(() => {
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) setFocusMode(false);
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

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
    setFocusedTask(focusTask);
    setFocusMode(true);
    if (document.fullscreenEnabled && !document.fullscreenElement) {
      void document.documentElement.requestFullscreen().catch(() => {});
    }
    if(activeFocus?.session.task_id===focusTask.id)return;
    const started = await beginFocusSession(focusTask.id);
    if (!started) {
      setFocusMode(false);
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    }
  }

  async function leaveFocusMode() {
    setFocusMode(false);
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    await stopFocusSession();
  }

  async function minimizeFocusMode() {
    setFocusMode(false);
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  }

  function chooseFocus(id: string) {
    setFocusId(id);
    try { window.localStorage.setItem(focusKey, id); } catch { /* Storage is optional. */ }
  }

  function clearFocus() {
    setFocusId(null);
    try { window.localStorage.removeItem(focusKey); } catch { /* Storage is optional. */ }
  }

  function changeStep(task: Task, itemId: string, done: boolean) {
    if (actionPending || stepPending) return;
    startStep(async () => {
      updateOptimisticTasks({ id: task.id, itemId, done });
      try {
        const result = await setTodayChecklistItem(task.id, itemId, done);
        if (result.error) {
          toast.danger(t.push.saveFail);
          router.refresh();
        }
      } catch {
        toast.danger(t.push.saveFail);
      }
    });
  }

  function finishTask(id: string) {
    if (actionPending || stepPending) return;
    startAction(async () => {
      updateOptimisticTasks({ id, status: "completed" });
      try {
        const result = await setTodayTaskStatus(id, true);
        if (!result.ok || !result.completedAt) { toast.danger(t.push.saveFail); router.refresh(); }
        else {
          const completedTask = tasks.find((item) => item.id === id) ?? activeFocus?.task;
          const completionToastId = toast.success(lang === "es" ? "Tarea completada" : "Task completed", {
            timeout: 8000,
            actionProps: {
              children: lang === "es" ? "Deshacer" : "Undo",
              onPress: async () => {
                await undoCompletion(id, result.completedAt!);
                toast.close(completionToastId);
              },
              className: "cursor-pointer border border-border bg-background text-foreground hover:bg-muted/10",
            },
          });
          if (focusId === id) clearFocus();
          const next = completedTask?.next_task_id && tasks.find((item) => item.id === completedTask.next_task_id);
          if (next) toast.success(`${t.task.nextSuggested} ${next.title}`);
          if (focusMode) {
            const nextFocusTask = next && next.status==="pending" ? next : focusCandidates.find((item) => item.id !== id && item.status === "pending");
            if (nextFocusTask) {
              chooseFocus(nextFocusTask.id);
              setFocusedTask(nextFocusTask);
              const started = await beginFocusSession(nextFocusTask.id);
              if (!started) {
                setFocusMode(false);
                if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
              }
            } else {
              await leaveFocusMode();
            }
          }
        }
      } catch { toast.danger(t.push.saveFail); }
    });
  }

  function changeTaskStatus(task: Task) {
    if (actionPending || stepPending) return;
    if (task.status === "pending") {
      finishTask(task.id);
      return;
    }
    startAction(async () => {
      updateOptimisticTasks({ id: task.id, status: "pending" });
      try {
        const result = await setTodayTaskStatus(task.id, false, task.completed_at ?? undefined);
        if (result.error) { toast.danger(t.push.saveFail); router.refresh(); }
      } catch { toast.danger(t.push.saveFail); }
    });
  }

  function moveTomorrow(id: string) {
    if (actionPending || stepPending) return;
    startAction(async () => {
      try {
        const result = await moveTodayTaskToTomorrow(id, today);
        if (result.error) { toast.danger(t.push.saveFail); router.refresh(); }
        else if (focusId === id) clearFocus();
      } catch { toast.danger(t.push.saveFail); }
    });
  }

  function undoCompletion(id: string, completedAt: string) {
    if (actionPending) return;
    startAction(async () => {
      updateOptimisticTasks({ id, status: "pending" });
      try {
        const result = await setTodayTaskStatus(id, false, completedAt);
        if (result.error) {
          toast.danger(t.push.saveFail);
          router.refresh();
          return;
        }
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
        optimisticTasks.filter((t) => t.due_date && t.due_date < today && t.status !== "completed"),
        { query, showCompleted: true, sort, lang }
      ),
    [optimisticTasks, today, query, sort, lang]
  );

  const todayAll = useMemo(
    () =>
      applyTaskFilters(
        optimisticTasks.filter((t) => t.due_date === today),
        { query, showCompleted: true, sort, lang }
      ),
    [optimisticTasks, today, query, sort, lang]
  );

  const pillScope = useMemo(() => [...overdueAll, ...todayAll], [overdueAll, todayAll]);

  const overdue = useMemo(
    () =>
      (showCompleted ? overdueAll : overdueAll.filter((t) => t.status !== "completed")).filter(
        (t) => listId === "all" || t.list_id === listId || (listId === "none" && !t.list_id)
      ),
    [overdueAll, listId, showCompleted]
  );

  const todayTasks = useMemo(
    () =>
      (showCompleted ? todayAll : todayAll.filter((t) => t.status !== "completed")).filter(
        (t) => listId === "all" || t.list_id === listId || (listId === "none" && !t.list_id)
      ),
    [todayAll, listId, showCompleted]
  );


  const pendingToday = todayTasks.filter((t) => t.status !== "completed").length;
  const visiblePending = todayTasks.filter((task) => task.status !== "completed");
  const visibleCompleted = todayAll.filter((task) => task.status === "completed" && (listId === "all" || task.list_id === listId || (listId === "none" && !task.list_id)));
  const scheduled = useMemo(() => optimisticTasks.filter((task) => task.due_date === today), [optimisticTasks, today]);
  const progressTasks = useMemo(() => sortTasks(scheduled, sort, lang), [scheduled, sort, lang]);
  const focusCandidates = applyTaskFilters(scheduled, { query: "", showCompleted: true, sort: "priority", lang });
  const totalPendingToday = optimisticTasks.filter((task) => task.status !== "completed" && task.due_date && task.due_date <= today).length;
  const completedCount = scheduled.filter((task) => task.status === "completed").length;
  const taskProgress = progressTasks.map((task) => {
    const steps = task.checklist ?? [];
    const value = task.status === "completed"
      ? 1
      : steps.length > 0
        ? steps.filter((step) => step.done).length / steps.length
        : 0;
    return { id: task.id, value };
  });
  const progressPercent = taskProgress.length
    ? taskProgress.reduce((sum, task) => sum + task.value, 0) / taskProgress.length * 100
    : 0;
  const elapsed = activeFocus ? Math.max(0, Math.floor((nowMs - new Date(activeFocus.session.started_at).getTime()) / 1000)) : 0;
  const focusTask = activeFocus?.task ? (optimisticTasks.find(t=>t.id===activeFocus.task?.id)??activeFocus.task) : focusCandidates.find((task) => task.id === focusId && task.status !== "completed") ?? focusCandidates.find((task) => task.status !== "completed");
  const dateLabel = longDateLabel(today, lang);

  useEffect(() => {
    setCompactMode(focusMode);
    return () => setCompactMode(false);
  }, [focusMode, setCompactMode]);

  if (focusMode && focusTask) {
    const checklist = focusTask.checklist ?? [];
    const completedSteps = checklist.filter((item) => item.done).length;
    const nextStep = checklist.find((item) => !item.done);

    return (
      <div className="fixed inset-0 z-[10000] flex min-h-dvh flex-col overflow-y-auto bg-background px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8 sm:pt-8 sm:pb-8">
        <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 border-b border-border pb-4 sm:pb-5">
          <div className="min-w-0">
            <p className="text-lg font-semibold text-accent sm:text-xl">{lang === "es" ? "Enfoque" : "Focus"}</p>
            <div className="mt-2 h-3 w-56 overflow-hidden rounded-full bg-accent/15 sm:w-72" role="progressbar" aria-label={lang === "es" ? "Progreso de hoy" : "Today's progress"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progressPercent)}>
              <div className="h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none" style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
          <button type="button" onClick={() => void minimizeFocusMode()} className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border transition-colors hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" aria-label={lang === "es" ? "Minimizar enfoque" : "Minimize focus"} title={lang === "es" ? "Minimizar enfoque" : "Minimize focus"}>
            <Minimize2 size={18} />
          </button>
        </header>

        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center py-8 sm:py-12">
          <div className="flex flex-col gap-6 sm:gap-8">
            <div className="min-w-0">
              <h1 className="max-w-[20ch] text-[clamp(2rem,5vw,4.5rem)] leading-[1.08] font-semibold tracking-tight text-balance break-words">{focusTask.title}</h1>
              <div className="mt-6 flex items-center gap-3 text-accent sm:mt-8">
                <Timer size={28} className="shrink-0" aria-hidden="true" />
                <span className="text-[clamp(2.25rem,6vw,4rem)] leading-none font-semibold tabular-nums" role="timer" aria-label={lang === "es" ? "Tiempo de enfoque" : "Focus time"}>{activeFocus ? formatElapsed(elapsed) : (focusStarting ? "…" : "00:00")}</span>
              </div>
            </div>

            {checklist.length > 0 && <section aria-label={lang === "es" ? "Pasos de la tarea" : "Task steps"} className="border-t border-border pt-5 sm:pt-6">
              <div className="mb-3 flex items-center justify-between gap-3 text-sm">
                <h2 className="font-semibold">{lang === "es" ? "Pasos" : "Steps"}</h2>
                <span className="tabular-nums text-muted">{completedSteps}/{checklist.length}</span>
              </div>
              <div className="max-h-[36dvh] space-y-2 overflow-y-auto pr-1 sm:max-h-[32dvh]">
                {checklist.map((item) => <label key={item.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl bg-accent/5 px-3 py-2.5 text-base transition-colors hover:bg-accent/10 focus-within:outline-2 focus-within:outline-accent"><input className="h-5 w-5 shrink-0 accent-accent" type="checkbox" checked={item.done} disabled={stepPending || actionPending} onChange={() => changeStep(focusTask, item.id, !item.done)} /><span className={`min-w-0 break-words ${item.done ? "text-muted line-through" : ""}`}>{item.text}</span></label>)}
              </div>
            </section>}
          </div>
        </main>

        <footer className="mx-auto w-full max-w-3xl border-t border-border bg-background pt-4 sm:pt-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
            {nextStep && <button type="button" disabled={actionPending || stepPending || focusStarting} onClick={() => changeStep(focusTask, nextStep.id, true)} className="min-h-12 cursor-pointer rounded-xl border border-accent px-5 py-3 text-sm font-semibold text-accent transition-colors hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50">{lang === "es" ? "Marcar siguiente paso" : "Complete next step"}</button>}
            <button type="button" disabled={actionPending || stepPending || focusStarting} onClick={() => finishTask(focusTask.id)} className="min-h-12 cursor-pointer rounded-xl bg-accent px-6 py-3 text-sm font-semibold text-accent-foreground transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50">{lang === "es" ? "Completar tarea" : "Complete task"}</button>
          </div>
        </footer>
      </div>
    );
  }

  return (
    <div className={focusMode ? "fixed inset-0 z-[10000] flex min-h-dvh flex-col gap-6 overflow-y-auto bg-background px-5 py-6 sm:px-10 sm:py-9" : "flex flex-col gap-5"}>
      {!focusMode && <FadeIn>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-balance">{t.today.title}</h1>
            <p className="mt-1 text-sm text-muted capitalize">{dateLabel}</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setTaskPickerOpen(true)} className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-medium transition-colors hover:border-accent/50 hover:text-accent"><ListTodo size={16} />{lang === "es" ? `Ver todas las tareas (${totalPendingToday})` : `View all tasks (${totalPendingToday})`}</button>
            <TaskFormModal lists={lists} tasks={tasks} defaultDueDate={today} />
          </div>
        </div>
      </FadeIn>}

      <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5" aria-label={lang === "es" ? "Progreso de hoy" : "Today's progress"}>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-semibold">{lang === "es" ? "Tu progreso" : "Your progress"}</h2>
          <p className="text-sm tabular-nums text-muted" aria-live="polite">
            {lang === "es" ? `${completedCount} de ${scheduled.length} tareas completas` : `${completedCount} of ${scheduled.length} tasks completed`}
          </p>
        </div>
        <p className="mt-1 text-sm text-muted">{lang==="es"?"Avance medio":"Average progress"} · {new Intl.NumberFormat(lang,{style:"percent",maximumFractionDigits:1}).format(progressPercent/100)}</p>
        {taskProgress.length > 0 && taskProgress.length <= 8 ? (
          <div className="mt-3 flex gap-1.5" aria-hidden="true">
            {taskProgress.map((task) => <span key={task.id} className="relative h-2 flex-1 overflow-hidden rounded-full bg-accent/15"><span className="absolute inset-y-0 left-0 rounded-full bg-accent transition-[width] motion-reduce:transition-none" style={{ width: `${task.value * 100}%` }} /></span>)}
          </div>
        ) : (
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-accent/15" aria-hidden="true">
            <div className="h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none" style={{ width: `${progressPercent}%` }} />
          </div>
        )}
      </section>

      {focusTask ? (
        <section className={`rounded-3xl border border-accent/30 bg-surface p-5 shadow-sm sm:p-7 ${focusMode ? "flex-1 flex flex-col justify-center" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-semibold text-accent">{lang === "es" ? (focusMode ? "En enfoque" : "Siguiente tarea") : (focusMode ? "Focusing" : "Next task")}</span>
            <button type="button" onClick={() => focusMode ? void leaveFocusMode() : void enterFocusMode()} disabled={focusStarting} className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-border text-foreground transition-colors hover:border-accent/50 hover:bg-accent/10 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50" aria-label={lang === "es" ? (focusMode ? "Salir del modo foco" : `Iniciar enfoque: ${focusTask.title}`) : (focusMode ? "Exit focus mode" : `Start focus: ${focusTask.title}`)} title={lang === "es" ? (focusMode ? "Salir del modo foco" : "Iniciar enfoque") : (focusMode ? "Exit focus mode" : "Start focus")}>
              {focusMode ? <Minimize2 size={18} /> : <Play size={18} fill="currentColor" />}
            </button>
          </div>
          <h2 className={`mt-6 font-semibold tracking-tight text-balance ${focusMode ? "text-4xl sm:text-6xl" : "text-2xl sm:text-3xl"}`}>{focusTask.title}</h2>
          {focusTask.checklist?.length > 0 && <div className="mt-5 space-y-3">
            <p className="text-sm text-muted" aria-live="polite">{focusTask.checklist.filter((item) => item.done).length}/{focusTask.checklist.length} {lang === "es" ? "pasos" : "steps"}</p>
            {focusTask.checklist.map((item) => <label key={item.id} className="flex items-center gap-3 rounded-xl bg-muted/5 px-3 py-2 text-sm"><input className="accent-accent" type="checkbox" checked={item.done} disabled={stepPending || actionPending} onChange={() => changeStep(focusTask, item.id, !item.done)} /><span className={item.done ? "text-muted line-through" : ""}>{item.text}</span></label>)}
          </div>}
          <div className="mt-6 flex flex-wrap items-center gap-2">
            {focusTask.checklist?.find((item) => !item.done) && <button type="button" disabled={actionPending || stepPending || focusStarting} onClick={() => { const next = focusTask.checklist.find((item) => !item.done); if (next) changeStep(focusTask, next.id, true); }} className="cursor-pointer rounded-xl border border-accent px-4 py-2.5 text-sm font-semibold text-accent disabled:cursor-not-allowed disabled:opacity-50">{lang === "es" ? "Marcar siguiente paso" : "Complete next step"}</button>}
            <button type="button" disabled={actionPending || stepPending || focusStarting} onClick={() => finishTask(focusTask.id)} className="cursor-pointer rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-foreground disabled:cursor-not-allowed disabled:opacity-50">{lang === "es" ? "Completar tarea" : "Complete task"}</button>
            {(activeFocus || focusMode) && <div className="ml-auto flex flex-wrap items-center gap-2 rounded-xl bg-accent/10 px-4 py-3 text-base font-semibold tabular-nums text-accent"><Timer size={19} /><span>{activeFocus ? formatElapsed(elapsed) : (focusStarting ? "…" : "00:00")}</span><a href="/enfoque/semana" className="ml-1 text-sm underline">{lang === "es" ? "Ver enfoque" : "View focus"}</a>{!focusMode && <button type="button" aria-label={lang === "es" ? "Terminar sesión de enfoque" : "End focus session"} disabled={stoppingFocus} onClick={() => stopFocusSession()} className="ml-1 rounded-lg p-1.5 hover:bg-accent/10 disabled:opacity-50"><Square size={14} fill="currentColor" /></button>}</div>}
          </div>
        </section>
      ) : <section className="rounded-3xl border border-border bg-surface p-8 text-center"><p className="text-lg font-semibold">{lang === "es" ? "No hay tareas pendientes para hoy" : "No pending tasks today"}</p><p className="mt-2 text-sm text-muted">{lang === "es" ? "Puedes revisar la lista completa o crear una tarea nueva." : "Review the full list or create a new task."}</p></section>}

      {!focusMode && overdue.length>0 && <section className="flex items-center justify-between gap-3 rounded-xl border border-danger/30 bg-surface p-4">
        <h2 className="font-semibold text-danger">{t.today.overdue} ({overdue.length})</h2>
        <button type="button" className="rounded-xl border border-border px-4 py-2" onClick={()=>setTaskPickerOpen(true)}>{lang==="es"?"Revisar vencidas":"Review overdue"}</button>
      </section>}
      {!focusMode && <GlassModal isOpen={taskPickerOpen} onClose={() => setTaskPickerOpen(false)} title={lang === "es" ? "Tareas de hoy" : "Today's tasks"} subtitle={lang === "es" ? "Elige la tarea actual. El botón ▶ inicia el enfoque." : "Choose the current task. The ▶ button starts focus."} icon={<ListTodo size={20} />} maxWidth="4xl">
        <div className="flex flex-col gap-4">
          <details className="rounded-xl border border-border bg-surface p-3" open>
            <summary className="cursor-pointer text-sm font-semibold">{lang === "es" ? "Filtrar y ordenar" : "Filter and sort"}{(query || listId !== "all" || sort !== "priority") && " •"}</summary>
            <div className="mt-3 flex flex-col gap-3"><TaskToolbar query={query} onQuery={setQuery} showCompleted={showCompleted} onShowCompleted={setShowCompleted} sort={sort} onSort={setSort} hideCompletedToggle /><ListPills lists={lists} tasks={pillScope} value={listId} onChange={setListId} /></div>
          </details>
          <div className="flex flex-col gap-4">
          {overdue.length > 0 && (
        <details open className="rounded-xl border border-border bg-surface p-3">
          <summary className="cursor-pointer text-sm font-semibold">{t.today.overdue} ({overdue.length})</summary>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-danger">
              <AlertTriangle size={15} />
              {t.today.overdue} ({overdue.length})
            </h2>
            <button
              type="button"
              disabled={movingAll || isMoving}
              onClick={() => {
                if(!window.confirm(lang==="es"?`¿Mover a hoy las ${overdue.length} tareas vencidas?`:`Move all ${overdue.length} overdue tasks to today?`))return;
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

      <section className="flex flex-col gap-2.5">
        <h2 className="text-sm font-semibold text-foreground">
          {t.today.ofToday} ({pendingToday} {pendingToday === 1 ? t.today.pending : t.today.pendingPl})
        </h2>
        {visiblePending.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-8 text-center">
            <p className="text-4xl" aria-hidden>{query ? "∅" : "○"}</p>
            <p className="mt-2 font-medium">
              {query || listId !== "all" ? (lang === "es" ? "No hay tareas con estos filtros" : "No tasks match these filters") : scheduled.length > 0 && completedCount === scheduled.length ? (lang === "es" ? "Listo por hoy" : "Done for today") : t.today.empty}
            </p>
            {(query || listId !== "all" || scheduled.length === 0) && <p className="mt-1 text-sm text-muted">
              {query || listId !== "all" ? (lang === "es" ? "Cambia la búsqueda o la lista seleccionada." : "Change the search or selected list.") : t.today.emptyHint}
            </p>}
          </div>
        ) : (
        <TaskListGroup tasks={visiblePending} lists={lists} allTasks={tasks} sortable={{ sort }} hideFocusAction onFocus={(id) => { chooseFocus(id); setTaskPickerOpen(false); }} onMoveToTomorrow={moveTomorrow} onToggleStatus={changeTaskStatus} statusPending={actionPending || stepPending} />
            )}
          </section>
          {visibleCompleted.length > 0 && <details className="rounded-xl border border-border bg-surface p-3"><summary className="cursor-pointer text-sm font-semibold">{lang === "es" ? "Completadas" : "Completed"} ({visibleCompleted.length})</summary><div className="mt-3"><TaskListGroup tasks={visibleCompleted} lists={lists} allTasks={tasks} onToggleStatus={changeTaskStatus} statusPending={actionPending || stepPending} /></div></details>}
          </div>
        </div>
      </GlassModal>}
    </div>
  );
}

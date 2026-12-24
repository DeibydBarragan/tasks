"use client";
import { toast } from "@heroui/react";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Button, Spinner } from "@heroui/react";
import {
  Bell,
  CalendarDays,
  Check,
  Flag,
  ListTodo,
  Pencil,
  Timer,
  Trash2,
  Unlink,
  Workflow,
} from "lucide-react";
import { GlassModal } from "@/components/glass-modal";
import { TaskFormModal, TaskListBadge, priorityColor } from "@/components/task-form-modal";
import { FocusStartModal } from "@/components/focus-start-modal";
import { ChainPipelineModal } from "@/components/chain-pipeline-modal";
import { buildTaskChains, findChainForTask } from "@/lib/chains";
import { useLang } from "@/components/language";
import type { Task, TaskList } from "@/lib/types";
import {
  deleteReminder,
  getTaskReminders,
  setTodayChecklistItem,
  setTaskStatus,
  unchainTask,
} from "@/actions/tasks";
import { isOverdueISO, shortDateLabel, toLocalISODate, formatHours } from "@/lib/dates";

/** Detalle completo de la tarea: descripción íntegra + checklist interactivo. */
export function TaskDetailModal({
  task,
  list,
  lists,
  tasks,
  trigger,
  open,
  onClose,
}: {
  task: Task;
  list: TaskList | null | undefined;
  lists: TaskList[];
  tasks: Task[];
  trigger?: React.ReactNode;
  open?: boolean;
  onClose?: () => void;
}) {
  const { lang, t } = useLang();
  const [internalOpen, setInternalOpen] = useState(false);
  const [showPipeline, setShowPipeline] = useState(false);
  const [unchainConfirm, setUnchainConfirm] = useState(false);
  const [rems, setRems] = useState<{ id: string; remind_at: string; sent: boolean }[]>([]);
  const [done, setDone] = useState(task.status === "completed");
  const [pending, startTransition] = useTransition();
  const [isUnchaining, startUnchainTransition] = useTransition();
  const isOpen = open ?? internalOpen;
  const today = toLocalISODate();
  const items = task.checklist ?? [];
  const doneItems = items.filter((it) => it.done).length;
  const chain = useMemo(() => findChainForTask(buildTaskChains(tasks), task.id), [tasks, task.id]);

  const close = onClose ?? (() => setInternalOpen(false));

  useEffect(() => {
    if (isOpen) {
      let live = true;
      getTaskReminders(task.id).then((res) => {
        if (live) {
          if (res.ok) setRems(res.data);
          else toast.danger(t.task.saveFail);
        }
      });
      return () => {
        live = false;
      };
    }
  }, [isOpen, task.id, task.updated_at, t.task.saveFail]);

  function handleToggle() {
    const prev = done;
    setDone(!prev);
    startTransition(async () => {
      const res = await setTaskStatus(task.id, !prev);
      if (res?.error) {
        setDone(prev);
        toast.danger(t.task.saveFail);
      }
    });
  }

  return (
    <>
      {trigger && (
        <span
          role="button"
          tabIndex={0}
          aria-label={`${t.task.openDetail}: ${task.title}`}
          onClick={() => setInternalOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") setInternalOpen(true);
          }}
          className="inline-flex cursor-pointer"
        >
          {trigger}
        </span>
      )}

      <GlassModal
        isOpen={isOpen && !showPipeline}
        onClose={close}
        title={t.task.detailTitle}
        icon={<ListTodo size={20} />}
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <button
              type="button"
              role="checkbox"
              aria-checked={done}
              aria-label={done ? t.task.markPending : t.task.markDone}
              onClick={handleToggle}
              disabled={pending}
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-all cursor-pointer ${
                done ? "border-accent bg-accent text-accent-foreground" : "border-muted hover:border-accent"
              }`}
            >
              {pending ? (
                <Spinner size="sm" color="current" className="h-3 w-3" />
              ) : (
                done && <Check size={15} strokeWidth={3} />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <p className={`text-base font-semibold leading-snug ${done ? "line-through text-muted" : ""}`}>
                {task.title}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span
                  className="inline-flex items-center gap-1 text-[11px] font-semibold"
                  style={{ color: priorityColor(task.priority) }}
                >
                  <Flag size={12} />
                  {t.priorities[task.priority]}
                </span>
                {task.due_date && (
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] ${
                      task.status !== "completed" && isOverdueISO(task.due_date, today)
                        ? "text-danger font-semibold"
                        : "text-muted"
                    }`}
                  >
                    <CalendarDays size={12} />
                    {shortDateLabel(task.due_date, today, lang)}
                    {task.due_time ? ` · ${task.due_time}` : ""}
                  </span>
                )}
                <TaskListBadge list={list} truncate={false} />
                {task.estimated_hours != null && (
                  <span
                    className="inline-flex items-center gap-1 text-[11px] text-muted tabular-nums"
                    title={t.task.estimated}
                  >
                    <Timer size={12} />
                    {formatHours(task.estimated_hours, lang)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {task.description && (
            <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">
              {task.description}
            </p>
          )}

          {items.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold">
                {t.task.checklistTitle}
                <span className="ml-1.5 font-normal text-muted tabular-nums">
                  ({doneItems}/{items.length})
                </span>
              </span>
              <div className="flex flex-col gap-1">
                {items.map((it) => (
                  <CheckRow key={it.id} taskId={task.id} item={it} done={done} />
                ))}
              </div>
            </div>
          )}

          {rems.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold">
                {t.task.remindersTitle}
                <span className="ml-1.5 font-normal text-muted tabular-nums">({rems.length})</span>
              </span>
              <div className="flex flex-col gap-1">
                {rems.map((r) => (
                  <div key={r.id} className="flex items-center gap-2 rounded-xl px-2 py-1 text-sm">
                    <Bell size={13} className={r.sent ? "text-muted" : "text-accent shrink-0"} />
                    <span className="min-w-0 flex-1 truncate text-xs text-muted tabular-nums">
                      {new Date(r.remind_at).toLocaleString(lang, {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                      {r.sent ? " ✓" : ""}
                    </span>
                    <button
                      type="button"
                      aria-label={t.del.confirm}
                      onClick={async () => {
                        if ((await deleteReminder(r.id, task.id)).error) {
                          toast.danger(t.task.saveFail);
                          return;
                        }
                        setRems((prev) => prev.filter((p) => p.id !== r.id));
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted hover:text-danger transition-colors cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <FocusStartModal
              lists={lists}
              tasks={tasks}
              defaultTaskId={task.id}
              triggerLabel={t.focus.start}
              expandOnStart
            />
            {chain && (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  className="rounded-xl glass-btn font-semibold"
                  onPress={() => setShowPipeline(true)}
                >
                  <Workflow size={14} className="mr-1" />
                  {t.task.viewChain}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="rounded-xl glass-btn font-semibold text-danger hover:bg-danger/10"
                  onPress={() => setUnchainConfirm(true)}
                  aria-label={t.chains.unchainTask}
                >
                  <Unlink size={14} className="mr-1" />
                  {t.chains.unchainConfirm}
                </Button>
              </>
            )}
            <TaskFormModal
              lists={lists}
              tasks={tasks}
              initial={task}
              trigger={
                <span className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-accent-foreground hover:opacity-90 cursor-pointer">
                  <Pencil size={14} />
                  {t.task.edit}
                </span>
              }
            />
          </div>
        </div>
      </GlassModal>

      {unchainConfirm && (
        <GlassModal isOpen={true} onClose={() => setUnchainConfirm(false)} maxWidth="sm" hideHeaderDivider>
          <div className="flex flex-col items-center text-center gap-4 py-2">
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-danger/15 text-danger border border-danger/25 shadow-xs">
              <Unlink size={30} />
            </span>
            <div className="flex flex-col gap-1.5 max-w-xs">
              <h2 className="text-xl font-bold tracking-tight text-foreground">{t.chains.unchainTitle}</h2>
              <p className="text-sm text-muted leading-relaxed">
                «<strong>{task.title}</strong>» {t.chains.unchainMsg}
              </p>
            </div>
            <div className="flex items-center gap-3 w-full pt-2">
              <Button
                fullWidth
                variant="secondary"
                className="rounded-xl h-10 font-medium glass-btn"
                onPress={() => setUnchainConfirm(false)}
                isDisabled={isUnchaining}
              >
                {t.chains.cancel}
              </Button>
              <Button
                fullWidth
                variant="danger"
                className="rounded-xl h-10 font-semibold shadow-xs"
                onPress={() => {
                  startUnchainTransition(async () => {
                    if ((await unchainTask(task.id, task.updated_at)).error) {
                      toast.danger(t.task.saveFail);
                      return;
                    }
                    setUnchainConfirm(false);
                    close();
                  });
                }}
                isDisabled={isUnchaining}
              >
                {isUnchaining ? <Spinner size="sm" color="current" /> : t.chains.unchainConfirm}
              </Button>
            </div>
          </div>
        </GlassModal>
      )}

      {chain && showPipeline && (
        <ChainPipelineModal
          isOpen={showPipeline}
          onClose={() => setShowPipeline(false)}
          chain={chain}
          lists={lists}
          tasks={tasks}
        />
      )}
    </>
  );
}

function CheckRow({
  taskId,
  item,
  done: taskDone,
}: {
  taskId: string;
  item: { id: string; text: string; done: boolean };
  done: boolean;
}) {
  const { t } = useLang();
  const [done, setDone] = useState(item.done);
  const [pending, startTransition] = useTransition();

  function toggle() {
    const prev = done;
    setDone(!prev);
    startTransition(async () => {
      const res = await setTodayChecklistItem(taskId, item.id, !prev);
      if (res?.error) {
        setDone(prev);
        toast.danger(t.task.saveFail);
      }
    });
  }

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={item.text}
      onClick={toggle}
      disabled={pending || taskDone}
      className="flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-white/20 dark:hover:bg-white/5 cursor-pointer disabled:cursor-default"
    >
      <span
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-all ${
          done ? "border-accent bg-accent text-accent-foreground" : "border-muted"
        }`}
      >
        {pending ? (
          <Spinner size="sm" color="current" className="h-3 w-3" />
        ) : (
          done && <Check size={13} strokeWidth={3} />
        )}
      </span>
      <span className={`min-w-0 flex-1 truncate text-sm ${done ? "line-through text-muted" : ""}`}>
        {item.text}
      </span>
    </button>
  );
}

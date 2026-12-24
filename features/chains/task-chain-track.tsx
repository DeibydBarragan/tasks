"use client";
import { toast } from "@heroui/react";

import { useMemo, useState, useTransition } from "react";

import { ArrowRight, Unlink } from "lucide-react";
import { Button, Spinner } from "@heroui/react";
import { GlassModal } from "@/components/ui/glass-modal";

import { TaskCard } from "@/features/tasks/task-card";

import { useLang } from "@/components/language";

import type { Task, TaskChain, TaskList } from "@/lib/types";
import { disconnectTasks, moveOrChainTask, unchainTask } from "@/actions/tasks";

import { ChainSection } from "./chain-section";
export type DropTarget = {
  targetTaskId: string;
  position: "before" | "after";
  isStandaloneArea?: boolean;
};

/**
 * Vista de flujos:
 * cabecera acordeón por cadena, pipeline horizontal con conectores
 * interactivos para desconectar (con confirmación), drag and drop para
 * reordenar o encadenar tareas, y sección de tareas independientes.
 */
export function TaskChainTrack({
  chains,
  standalone,
  lists,
  tasks,
  isInScope,
  showCompleted = true,
}: {
  chains: TaskChain[];
  standalone: Task[];
  lists: TaskList[];
  tasks: Task[];
  isInScope?: (t: Task) => boolean;
  showCompleted?: boolean;
}) {
  const { t } = useLang();
  const listById = useMemo(() => new Map(lists.map((l) => [l.id, l])), [lists]);
  const byId = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);

  // Estado global de Drag and Drop
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [isPending, startTransition] = useTransition();

  // Estado para modal de confirmación de desconexión
  const [disconnectingPair, setDisconnectingPair] = useState<{
    fromTask: Task;
    toTask: Task;
  } | null>(null);

  // Estado para modal de confirmación de sacar tarea de la cadena
  const [unchainingTask, setUnchainingTask] = useState<Task | null>(null);

  const chainedIds = useMemo(() => {
    const set = new Set<string>();
    for (const c of chains) {
      for (const task of c.tasks) set.add(task.id);
    }
    return set;
  }, [chains]);

  const isDraggingChainedTask = !!dragId && chainedIds.has(dragId);

  function handleDropTask(sourceId: string, targetId: string, position: "before" | "after") {
    setDragId(null);
    setDropTarget(null);
    startTransition(async () => {
      if (
        (
          await moveOrChainTask({
            sourceTaskId: sourceId,
            targetTaskId: targetId,
            version: byId.get(sourceId)?.updated_at,
            targetVersion: byId.get(targetId)?.updated_at,
            position,
          })
        ).error
      ) {
        toast.danger(t.task.saveFail);
        return;
      }
    });
  }

  function handleUnchainTask(taskId: string) {
    setDragId(null);
    setDropTarget(null);
    startTransition(async () => {
      if ((await unchainTask(taskId, byId.get(taskId)?.updated_at)).error) {
        toast.danger(t.task.saveFail);
        return;
      }
    });
  }

  function handleDisconnectConfirm() {
    if (!disconnectingPair) return;
    const { fromTask } = disconnectingPair;
    startTransition(async () => {
      if ((await disconnectTasks(fromTask.id, fromTask.updated_at)).error) {
        toast.danger(t.task.saveFail);
        return;
      }
      setDisconnectingPair(null);
    });
  }

  if (chains.length === 0 && standalone.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-surface p-8 text-center">
        <p className="text-4xl" aria-hidden>
          ○
        </p>
        <p className="mt-2 font-medium">{t.all.noTasks}</p>
        <p className="mt-1 text-sm text-muted">{t.all.newHint}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 w-full py-2">
      {chains.map((chain) => (
        <ChainSection
          key={chain.id}
          chain={chain}
          lists={lists}
          tasks={tasks}
          isInScope={isInScope}
          showCompleted={showCompleted}
          dragId={dragId}
          dropTarget={dropTarget}
          setDragId={setDragId}
          setDropTarget={setDropTarget}
          onDropTask={handleDropTask}
          onDisconnect={(from, to) => setDisconnectingPair({ fromTask: from, toTask: to })}
          onUnchain={(task) => setUnchainingTask(task)}
        />
      ))}

      {/* Sección de tareas independientes o drop zone para desencadenar */}
      {(standalone.length > 0 || isDraggingChainedTask) && (
        <section
          className={`flex flex-col gap-3 w-full rounded-2xl p-2 transition-all ${
            isDraggingChainedTask
              ? "border-2 border-dashed border-accent/40 bg-accent/5 ring-1 ring-accent/20"
              : ""
          }`}
          onDragOver={(e) => {
            if (isDraggingChainedTask) {
              e.preventDefault();
              setDropTarget({ targetTaskId: "", position: "after", isStandaloneArea: true });
            }
          }}
          onDrop={(e) => {
            if (isDraggingChainedTask && dragId) {
              e.preventDefault();
              handleUnchainTask(dragId);
            }
          }}
          aria-label={t.views.standalone}
        >
          <div className="w-full flex items-center justify-between p-2">
            <span className="text-xs font-semibold tracking-wider uppercase text-foreground/80">
              {t.views.standalone} ({standalone.length})
            </span>
            {isDraggingChainedTask && (
              <span className="text-xs font-semibold text-accent flex items-center gap-1.5 animate-pulse">
                <Unlink size={13} />
                {t.chains.dropToUnchain}
              </span>
            )}
          </div>

          {/* Banner para soltar y dejar en solitario */}
          {isDraggingChainedTask && (
            <div
              className={`w-full rounded-2xl border-2 border-dashed p-6 flex flex-col items-center justify-center gap-2 transition-all cursor-pointer ${
                dropTarget?.isStandaloneArea
                  ? "border-accent bg-accent/20 scale-[1.01] ring-2 ring-accent/30 text-accent"
                  : "border-accent/40 bg-accent/5 text-accent hover:border-accent/80 hover:bg-accent/10"
              }`}
            >
              <Unlink size={26} className="animate-bounce" />
              <span className="text-sm font-semibold">{t.chains.dropToUnchain}</span>
              <span className="text-xs text-muted text-center max-w-md">{t.chains.dropToUnchainSub}</span>
            </div>
          )}

          {standalone.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full [&>*]:min-w-0">
              {standalone.map((task) => {
                const isTargetBefore =
                  dropTarget?.targetTaskId === task.id &&
                  dropTarget.position === "before" &&
                  !dropTarget.isStandaloneArea;
                const isTargetAfter =
                  dropTarget?.targetTaskId === task.id &&
                  dropTarget.position === "after" &&
                  !dropTarget.isStandaloneArea;

                return (
                  <div
                    key={task.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/task-id", task.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDragId(task.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setDropTarget(null);
                    }}
                    onDragOver={(e) => {
                      if (!dragId || dragId === task.id) return;
                      e.preventDefault();
                      e.stopPropagation();
                      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      const isAfter = e.clientY > rect.top + rect.height / 2;
                      setDropTarget({
                        targetTaskId: task.id,
                        position: isAfter ? "after" : "before",
                      });
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (dragId && dragId !== task.id) {
                        const pos = dropTarget?.targetTaskId === task.id ? dropTarget.position : "after";
                        handleDropTask(dragId, task.id, pos);
                      }
                    }}
                    className={`relative transition-all ${
                      dragId === task.id ? "opacity-35 scale-[0.98]" : "cursor-grab active:cursor-grabbing"
                    }`}
                  >
                    {isTargetBefore && (
                      <div
                        aria-hidden
                        className="h-1.5 -mt-1 mb-2 rounded-full bg-accent shadow-[0_0_10px_rgba(var(--accent),0.7)] animate-pulse"
                      />
                    )}
                    <TaskCard
                      task={task}
                      list={task.list_id ? (listById.get(task.list_id) ?? null) : null}
                      lists={lists}
                      tasks={tasks}
                      nextTitle={task.next_task_id ? byId.get(task.next_task_id)?.title : null}
                    />
                    {isTargetAfter && (
                      <div
                        aria-hidden
                        className="h-1.5 -mb-1 mt-2 rounded-full bg-accent shadow-[0_0_10px_rgba(var(--accent),0.7)] animate-pulse"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Modal de confirmación para eliminar conexión */}
      {disconnectingPair && (
        <GlassModal isOpen={true} onClose={() => setDisconnectingPair(null)} maxWidth="sm" hideHeaderDivider>
          <div className="flex flex-col items-center text-center gap-4 py-2">
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-danger/15 text-danger border border-danger/25 shadow-xs">
              <Unlink size={30} />
            </span>

            <div className="flex flex-col gap-1.5 max-w-xs">
              <h2 className="text-xl font-bold tracking-tight text-foreground">{t.chains.disconnectTitle}</h2>
              <p className="text-sm text-muted leading-relaxed">{t.chains.disconnectMsg}</p>
            </div>

            <div className="flex items-center gap-2 p-3 w-full rounded-xl bg-surface/60 border border-border/50 text-xs text-foreground/90 font-medium justify-center">
              <span className="truncate max-w-[120px] font-semibold">{disconnectingPair.fromTask.title}</span>
              <ArrowRight size={14} className="text-danger shrink-0" />
              <span className="truncate max-w-[120px] font-semibold">{disconnectingPair.toTask.title}</span>
            </div>

            <div className="flex items-center gap-3 w-full pt-2">
              <Button
                fullWidth
                variant="secondary"
                className="rounded-xl h-10 font-medium glass-btn"
                onPress={() => setDisconnectingPair(null)}
                isDisabled={isPending}
              >
                {t.chains.cancel}
              </Button>
              <Button
                fullWidth
                variant="danger"
                className="rounded-xl h-10 font-semibold shadow-xs"
                onPress={handleDisconnectConfirm}
                isDisabled={isPending}
              >
                {isPending ? <Spinner size="sm" color="current" /> : t.chains.disconnectConfirm}
              </Button>
            </div>
          </div>
        </GlassModal>
      )}

      {/* Modal de confirmación para sacar tarea de la cadena */}
      {unchainingTask && (
        <GlassModal isOpen={true} onClose={() => setUnchainingTask(null)} maxWidth="sm" hideHeaderDivider>
          <div className="flex flex-col items-center text-center gap-4 py-2">
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-danger/15 text-danger border border-danger/25 shadow-xs">
              <Unlink size={30} />
            </span>

            <div className="flex flex-col gap-1.5 max-w-xs">
              <h2 className="text-xl font-bold tracking-tight text-foreground">{t.chains.unchainTitle}</h2>
              <p className="text-sm text-muted leading-relaxed">
                «<strong>{unchainingTask.title}</strong>» {t.chains.unchainMsg}
              </p>
            </div>

            <div className="flex items-center gap-3 w-full pt-2">
              <Button
                fullWidth
                variant="secondary"
                className="rounded-xl h-10 font-medium glass-btn"
                onPress={() => setUnchainingTask(null)}
                isDisabled={isPending}
              >
                {t.chains.cancel}
              </Button>
              <Button
                fullWidth
                variant="danger"
                className="rounded-xl h-10 font-semibold shadow-xs"
                onPress={() => {
                  handleUnchainTask(unchainingTask.id);
                  setUnchainingTask(null);
                }}
                isDisabled={isPending}
              >
                {isPending ? <Spinner size="sm" color="current" /> : t.chains.unchainConfirm}
              </Button>
            </div>
          </div>
        </GlassModal>
      )}
    </div>
  );
}

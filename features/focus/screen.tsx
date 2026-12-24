"use client";
import { useState, useEffect, useTransition } from "react";
import { toast } from "@heroui/react";
import { Timer, Minimize2 } from "lucide-react";
import { useLang } from "@/components/language";
import { useFocus } from "./context";
import { formatElapsed } from "./elapsed";
import type { Task, ActiveFocus } from "@/lib/types";
import { setTodayChecklistItem } from "@/actions/tasks";
import { useTaskToggle } from "@/features/tasks/use-task-toggle";

export function ExpandedFocusView({ active, onMinimize }: { active: ActiveFocus; onMinimize: () => void }) {
  const { lang, t } = useLang();
  const { stop, stopping } = useFocus();
  const [elapsed, setElapsed] = useState(active.elapsed_seconds);
  useEffect(() => {
    const timer = setInterval(
      () => setElapsed(Math.max(0, Math.floor((Date.now() - Date.parse(active.session.started_at)) / 1000))),
      1000,
    );
    return () => clearInterval(timer);
  }, [active.session.started_at]);
  if (!active.task)
    return (
      <section className="fixed inset-0 z-[10000] flex flex-col items-center justify-center gap-6 bg-background">
        <h1>{lang === "es" ? "Enfoque libre" : "Free focus"}</h1>
        <p className="text-5xl tabular-nums" role="timer">
          {formatElapsed(elapsed)}
        </p>
        <button type="button" onClick={onMinimize}>
          {lang === "es" ? "Minimizar enfoque" : "Minimize focus"}
        </button>
        <button type="button" disabled={stopping} onClick={() => void stop()}>
          {t.focus.stop}
        </button>
      </section>
    );
  return <FocusedTask focusTask={active.task} minimizeFocusMode={onMinimize} elapsed={elapsed} />;
}
function FocusedTask({
  focusTask,
  minimizeFocusMode,
  elapsed,
}: {
  focusTask: Task;
  minimizeFocusMode: () => void;
  elapsed: number;
}) {
  const { lang, t } = useLang();
  const { refresh, progress: progressPercent, stop, stopping } = useFocus();
  const { pending: actionPending, toggle, done } = useTaskToggle(focusTask);
  const [stepPending, startStep] = useTransition();
  const checklist = focusTask.checklist ?? [];
  const completedSteps = checklist.filter((item) => item.done).length;
  const nextStep = checklist.find((item) => !item.done);
  function changeStep(task: Task, id: string, value: boolean) {
    startStep(async () => {
      const saved = await setTodayChecklistItem(task.id, id, value, task.updated_at).catch(() => null);
      if (!saved?.ok) toast.danger(t.task.saveFail);
      await refresh();
    });
  }
  return (
    <div className="fixed inset-0 z-[10000] flex min-h-dvh flex-col overflow-y-auto bg-background px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8 sm:pt-8 sm:pb-8">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 border-b border-border pb-4 sm:pb-5">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-accent sm:text-xl">
            {lang === "es" ? "Enfoque" : "Focus"}
          </p>
          {progressPercent !== null && (
            <div
              className="mt-2 h-3 w-56 overflow-hidden rounded-full bg-accent/15 sm:w-72"
              role="progressbar"
              aria-label={lang === "es" ? "Progreso de hoy" : "Today's progress"}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progressPercent)}
            >
              <div
                className="h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => void minimizeFocusMode()}
          className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border transition-colors hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          aria-label={lang === "es" ? "Minimizar enfoque" : "Minimize focus"}
          title={lang === "es" ? "Minimizar enfoque" : "Minimize focus"}
        >
          <Minimize2 size={18} />
        </button>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center py-8 sm:py-12">
        <div className="flex flex-col gap-6 sm:gap-8">
          <div className="min-w-0">
            <h1 className="max-w-[20ch] text-[clamp(2rem,5vw,4.5rem)] leading-[1.08] font-semibold tracking-tight text-balance break-words">
              {focusTask.title}
            </h1>
            <div className="mt-6 flex items-center gap-3 text-accent sm:mt-8">
              <Timer size={28} className="shrink-0" aria-hidden="true" />
              <span
                className="text-[clamp(2.25rem,6vw,4rem)] leading-none font-semibold tabular-nums"
                role="timer"
                aria-label={lang === "es" ? "Tiempo de enfoque" : "Focus time"}
              >
                {formatElapsed(elapsed)}
              </span>
            </div>
          </div>

          {checklist.length > 0 && (
            <section
              aria-label={lang === "es" ? "Pasos de la tarea" : "Task steps"}
              className="border-t border-border pt-5 sm:pt-6"
            >
              <div className="mb-3 flex items-center justify-between gap-3 text-sm">
                <h2 className="font-semibold">{lang === "es" ? "Pasos" : "Steps"}</h2>
                <span className="tabular-nums text-muted">
                  {completedSteps}/{checklist.length}
                </span>
              </div>
              <div className="max-h-[36dvh] space-y-2 overflow-y-auto pr-1 sm:max-h-[32dvh]">
                {checklist.map((item) => (
                  <label
                    key={item.id}
                    className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl bg-accent/5 px-3 py-2.5 text-base transition-colors hover:bg-accent/10 focus-within:outline-2 focus-within:outline-accent"
                  >
                    <input
                      className="h-5 w-5 shrink-0 accent-accent"
                      type="checkbox"
                      checked={item.done}
                      disabled={stepPending || actionPending}
                      onChange={() => changeStep(focusTask, item.id, !item.done)}
                    />
                    <span className={`min-w-0 break-words ${item.done ? "text-muted line-through" : ""}`}>
                      {item.text}
                    </span>
                  </label>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>

      <footer className="mx-auto w-full max-w-3xl border-t border-border bg-background pt-4 sm:pt-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            className="min-h-12 rounded-xl px-3"
            disabled={stopping || actionPending}
            onClick={() => void stop()}
          >
            {t.focus.stop}
          </button>
          {nextStep && (
            <button
              type="button"
              disabled={actionPending || stepPending || done}
              onClick={() => changeStep(focusTask, nextStep.id, true)}
              className="min-h-12 cursor-pointer rounded-xl border border-accent px-5 py-3 text-sm font-semibold text-accent transition-colors hover:bg-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              {lang === "es" ? "Marcar siguiente paso" : "Complete next step"}
            </button>
          )}
          <button
            type="button"
            disabled={actionPending || stepPending || done}
            onClick={() => toggle()}
            className="min-h-12 cursor-pointer rounded-xl bg-accent px-6 py-3 text-sm font-semibold text-accent-foreground transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            {lang === "es" ? "Completar tarea" : "Complete task"}
          </button>
        </div>
      </footer>
    </div>
  );
}

"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Button, Spinner, toast } from "@heroui/react";
import { Minimize2, Square, Timer } from "lucide-react";
import { useLang } from "@/components/language";
import { stopFocus } from "@/actions/focus";
import type { ActiveFocus } from "@/lib/types";
import type { Task } from "@/lib/types";
import { setTodayChecklistItem } from "@/actions/tasks";

type Ctx = {
  active: ActiveFocus | null;
  refresh: () => Promise<void>;
  stopping: boolean;
  stop: () => Promise<void>;
  compactMode: boolean;
  setCompactMode: (value: boolean) => void;
  focusedTask: Task | null;
  setFocusedTask: (task: Task | null) => void;
  focusExpanded: boolean;
  setFocusExpanded: (value: boolean) => void;
};

const FocusCtx = createContext<Ctx>({
  active: null,
  refresh: async () => {},
  stopping: false,
  stop: async () => {},
  compactMode: false,
  setCompactMode: () => {},
  focusedTask: null,
  setFocusedTask: () => {},
  focusExpanded: false,
  setFocusExpanded: () => {},
});

export function useFocus() {
  return useContext(FocusCtx);
}

export function formatElapsed(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Provee el timer global: solo la sesión (estable); el segundero vive en la píldora. */
export function FocusProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState<ActiveFocus | null>(null);
  const [stopping, setStopping] = useState(false);
  const [compactMode, setCompactMode] = useState(false);
  const [focusedTask, setFocusedTask] = useState<Task | null>(null);
  const [focusExpanded, setFocusExpanded] = useState(false);
  const activeRef = useRef<ActiveFocus | null>(null);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const channel = useRef<BroadcastChannel | null>(null);
  const generation = useRef(0);
  const reconcile = useCallback(async () => {
    if (document.visibilityState === "hidden") return;
    const current = ++generation.current;
    try {
      const res = await fetch("/api/focus/active", { cache: "no-store" });
      if (!res.ok) return;
      const { active: next } = (await res.json()) as { active: ActiveFocus | null };
      if (current !== generation.current) return;
      setActive(next);
      setFocusedTask(next?.task ?? null);
      if (!next) setFocusExpanded(false);
    } catch {
      /* Keep the clock running during a connection loss. */
    }
  }, []);
  const refresh = useCallback(async () => {
    channel.current?.postMessage("changed");
    await reconcile();
  }, [reconcile]);
  useEffect(() => {
    const revision = generation;
    const bus = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("tasks-focus") : null;
    channel.current = bus;
    if (bus) bus.onmessage = () => void reconcile();
    const initial = window.setTimeout(reconcile, 0);
    const poll = window.setInterval(reconcile, 90000);
    document.addEventListener("visibilitychange", reconcile);
    return () => {
      revision.current++;
      clearTimeout(initial);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", reconcile);
      bus?.close();
      channel.current = null;
    };
  }, [reconcile]);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) setFocusExpanded(false);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  async function stop() {
    if (!activeRef.current || stopping) return;
    setStopping(true);
    const { id, revision } = activeRef.current.session;
    const res = await stopFocus(id, revision).catch(() => ({ error: "network" }));
    setStopping(false);
    if (res?.error) {
      toast.danger("Error");
      await refresh();
    } else {
      setActive(null);
      setFocusExpanded(false);
      setFocusedTask(null);
      refresh();
    }
  }

  return (
    <FocusCtx.Provider
      value={{
        active,
        refresh,
        stopping,
        stop,
        compactMode,
        setCompactMode,
        focusedTask,
        setFocusedTask,
        focusExpanded,
        setFocusExpanded,
      }}
    >
      {children}
      {focusExpanded && active && (
        <ExpandedFocusView
          task={focusedTask?.id === active.session.task_id ? focusedTask : null}
          onMinimize={() => {
            setFocusExpanded(false);
            if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
          }}
        />
      )}
      <FocusPill />
    </FocusCtx.Provider>
  );
}

/** Píldora flotante abajo-derecha visible en todas las secciones con timer. */
function FocusPill() {
  const { active, stopping, stop, compactMode, focusExpanded, setFocusExpanded } = useFocus();
  const { t } = useLang();
  const [elapsed, setElapsed] = useState(0);

  // Segundero LOCAL: solo re-renderiza la píldora, nunca la app.
  const activeId = active?.session.id ?? null;
  const activeElapsed = active?.elapsed_seconds ?? 0;
  useEffect(() => {
    if (!active) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setElapsed(activeElapsed);
    const tick = setInterval(() => setElapsed((v) => v + 1), 1000);
    return () => clearInterval(tick);
  }, [active, activeId, activeElapsed]);

  // Tiempo en el título de la pestaña mientras corre.
  useEffect(() => {
    if (!active) return;
    const base = document.title.replace(/^\([\d:]+\) /, "");
    document.title = `(${formatElapsed(elapsed)}) ${base}`;
    return () => {
      document.title = document.title.replace(/^\([\d:]+\) /, "");
    };
  }, [active, elapsed]);

  if (!active || compactMode || focusExpanded) return null;
  const color = active.list_color ?? "var(--accent)";

  return (
    <div className="fixed bottom-4 right-4 z-[9000] flex items-center gap-2.5 rounded-2xl glass-dropdown px-3.5 py-2.5 shadow-lg">
      <span className="relative flex h-2.5 w-2.5">
        <span
          className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60"
          style={{ backgroundColor: color }}
        />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
      </span>
      <button
        type="button"
        onClick={() => {
          setFocusExpanded(true);
          if (document.fullscreenEnabled && !document.fullscreenElement)
            void document.documentElement.requestFullscreen().catch(() => {});
        }}
        className="flex min-w-0 items-center gap-1.5 cursor-pointer text-left"
        title={active.task_title ?? t.focus?.noTask ?? ""}
      >
        <Timer size={15} className="text-muted shrink-0" />
        <span className="text-sm font-bold tabular-nums">{formatElapsed(elapsed)}</span>
        {active.task_title && (
          <span className="max-w-[140px] truncate text-xs text-muted">{active.task_title}</span>
        )}
      </button>
      <Button
        isIconOnly
        size="sm"
        variant="ghost"
        aria-label="Stop"
        className="h-8 w-8 rounded-xl text-muted hover:text-danger"
        isDisabled={stopping}
        onPress={() => stop()}
      >
        {stopping ? <Spinner size="sm" color="current" /> : <Square size={14} fill="currentColor" />}
      </Button>
    </div>
  );
}

function ExpandedFocusView({ task, onMinimize }: { task: Task | null; onMinimize: () => void }) {
  const { active, setFocusedTask } = useFocus();
  const { lang } = useLang();
  const [elapsed, setElapsed] = useState(0);
  const [savingStep, setSavingStep] = useState<string | null>(null);
  useEffect(() => {
    if (!active) return;
    const tick = () =>
      setElapsed(
        Math.max(0, Math.floor((Date.now() - new Date(active.session.started_at).getTime()) / 1000)),
      );
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  const items = task?.checklist ?? [];
  return (
    <div className="fixed inset-0 z-[10000] flex min-h-dvh flex-col overflow-y-auto bg-background px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-8 sm:pt-8 sm:pb-8">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between border-b border-border pb-4">
        <div>
          <p className="text-lg font-semibold text-accent">{lang === "es" ? "Enfoque" : "Focus"}</p>
          <p className="mt-1 flex items-center gap-2 text-sm text-muted">
            <Timer size={15} />
            {formatElapsed(elapsed)}
          </p>
        </div>
        <button
          type="button"
          onClick={onMinimize}
          title={lang === "es" ? "Minimizar enfoque" : "Minimize focus"}
          aria-label={lang === "es" ? "Minimizar enfoque" : "Minimize focus"}
          className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-xl border border-border hover:bg-accent/10"
        >
          <Minimize2 size={18} />
        </button>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 py-8 sm:py-12">
        <h1 className="max-w-[20ch] break-words text-[clamp(2rem,5vw,4.5rem)] leading-tight font-semibold tracking-tight text-balance">
          {task?.title ?? active?.task_title ?? (lang === "es" ? "Enfoque libre" : "Free focus")}
        </h1>
        {task && items.length > 0 && (
          <section className="border-t border-border pt-5">
            <h2 className="mb-3 text-sm font-semibold">
              {lang === "es" ? "Pasos" : "Steps"}{" "}
              <span className="font-normal text-muted">
                ({items.filter((item) => item.done).length}/{items.length})
              </span>
            </h2>
            <div className="max-h-[40dvh] space-y-2 overflow-y-auto">
              {items.map((item) => (
                <label
                  key={item.id}
                  className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl bg-accent/5 px-3 py-2.5 text-base"
                >
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-accent"
                    checked={item.done}
                    disabled={!!savingStep}
                    onChange={async () => {
                      setSavingStep(item.id);
                      const result = await setTodayChecklistItem(task.id, item.id, !item.done);
                      if (!result.error)
                        setFocusedTask({
                          ...task,
                          checklist: items.map((entry) =>
                            entry.id === item.id ? { ...entry, done: !item.done } : entry,
                          ),
                        });
                      else
                        toast.danger(
                          lang === "es"
                            ? "No se pudo guardar. Inténtalo de nuevo."
                            : "Could not save. Please try again.",
                        );
                      setSavingStep(null);
                    }}
                  />
                  <span className={item.done ? "text-muted line-through" : ""}>{item.text}</span>
                </label>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

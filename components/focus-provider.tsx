"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button, Spinner, toast } from "@heroui/react";
import { Square, Timer } from "lucide-react";
import { usePathname } from "next/navigation";
import { useLang } from "@/components/language";
import { stopFocus } from "@/actions/focus";
import type { ActiveFocus } from "@/lib/types";

import { FocusCtx, useFocus } from "@/features/focus/context";
export { useFocus } from "@/features/focus/context";
import { ExpandedFocusView } from "@/features/focus/screen";

import { formatElapsed } from "@/features/focus/elapsed";
export { formatElapsed } from "@/features/focus/elapsed";
/** Provee el timer global: solo la sesión (estable); el segundero vive en la píldora. */
export function FocusProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState<ActiveFocus | null>(null);
  const [stopping, setStopping] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [focusExpanded, setFocusExpanded] = useState(false);
  const pathname = usePathname();
  const viewport = useRef<HTMLDivElement>(null);
  useEffect(() => {
    viewport.current?.scrollTo?.(0, 0);
  }, [pathname]);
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
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      setActive(null);
      setFocusExpanded(false);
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
        progress,
        setProgress,
        focusExpanded,
        setFocusExpanded,
      }}
    >
      <div className="flex h-dvh flex-col">
        <div ref={viewport} inert={!!active && focusExpanded} className="min-h-0 flex-1 overflow-y-auto">
          {children}
        </div>
        <FocusPill />
      </div>
      {focusExpanded && active && (
        <ExpandedFocusView
          key={active.session.id}
          active={active}
          onMinimize={() => {
            setFocusExpanded(false);
            if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
          }}
        />
      )}
    </FocusCtx.Provider>
  );
}

/** Píldora flotante abajo-derecha visible en todas las secciones con timer. */
function FocusPill() {
  const { active, stopping, stop, focusExpanded, setFocusExpanded } = useFocus();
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

  if (!active || focusExpanded) return null;
  const color = active.list_color ?? "var(--accent)";

  return (
    <div className="my-2 mr-4 ml-auto mb-[max(0.5rem,env(safe-area-inset-bottom))] flex max-w-[calc(100%-2rem)] shrink-0 items-center gap-2.5 rounded-2xl glass-dropdown px-3.5 py-2.5 shadow-lg">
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
        aria-label={t.focus.stop}
        className="h-8 w-8 rounded-xl text-muted hover:text-danger"
        isDisabled={stopping}
        onPress={() => stop()}
      >
        {stopping ? <Spinner size="sm" color="current" /> : <Square size={14} fill="currentColor" />}
      </Button>
    </div>
  );
}

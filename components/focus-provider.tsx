"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Button, Spinner, toast } from "@heroui/react";
import { Square, Timer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLang } from "@/components/language";
import { stopFocus } from "@/actions/focus";
import type { ActiveFocus } from "@/lib/types";

type Ctx = {
  active: ActiveFocus | null;
  refresh: () => Promise<void>;
  stopping: boolean;
  stop: () => Promise<void>;
  compactMode: boolean;
  setCompactMode: (value: boolean) => void;
};

const FocusCtx = createContext<Ctx>({
  active: null,
  refresh: async () => {},
  stopping: false,
  stop: async () => {},
  compactMode: false,
  setCompactMode: () => {},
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
  const activeRef = useRef<ActiveFocus | null>(null);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/focus/active", { cache: "no-store" });
      const json = (await res.json()) as { active: ActiveFocus | null };
      setActive(json.active);
    } catch {
      // sin red: conserva el estado
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh();
    // 20 s con timer activo, 60 s en reposo (cuota)
    const poll = setInterval(refresh, active ? 20000 : 60000);
    // Refresca al volver a la pestaña
    const onVis = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, !!active]);

  async function stop() {
    if (!activeRef.current || stopping) return;
    setStopping(true);
    const res = await stopFocus();
    setStopping(false);
    if (res?.error) {
      toast.danger("Error");
    } else {
      setActive(null);
      refresh();
    }
  }

  return (
    <FocusCtx.Provider value={{ active, refresh, stopping, stop, compactMode, setCompactMode }}>
      {children}
      <FocusPill />
    </FocusCtx.Provider>
  );
}

/** Píldora flotante abajo-derecha visible en todas las secciones con timer. */
function FocusPill() {
  const { active, stopping, stop, compactMode } = useFocus();
  const { t } = useLang();
  const router = useRouter();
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

  if (!active || compactMode) return null;
  const color = active.list_color ?? "var(--accent)";

  return (
    <div className="fixed bottom-4 right-4 z-[9000] flex items-center gap-2.5 rounded-2xl glass-dropdown px-3.5 py-2.5 shadow-lg">
      <span className="relative flex h-2.5 w-2.5">
        <span
          className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60"
          style={{ backgroundColor: color }}
        />
        <span
          className="relative inline-flex h-2.5 w-2.5 rounded-full"
          style={{ backgroundColor: color }}
        />
      </span>
      <button
        type="button"
        onClick={() => router.push("/enfoque/semana")}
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

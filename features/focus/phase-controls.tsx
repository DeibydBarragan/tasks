"use client";
import { useEffect, useState } from "react";
import { useFocus } from "./context";
import { changePhase, discardFocus } from "@/actions/focus";
import { useLang } from "@/components/language";
import { useElapsed } from "./clock";
import { workSeconds } from "@/lib/focus-timer";
import { formatElapsed } from "./elapsed";

// Reconcile the persisted boundary with the server after sleep. Revisions fence concurrent tabs.
export function PhaseBoundary() {
  const { active, refresh } = useFocus();
  const row = active?.session;
  const id = row?.id,
    revision = row?.revision,
    end = row?.phase_ends;
  useEffect(() => {
    if (!id || !revision || !end) return;
    let disposed = false,
      busy = false,
      timer: number;
    function schedule() {
      clearTimeout(timer);
      if (disposed || busy || document.visibilityState === "hidden") return;
      const delay = Date.parse(end!) - Date.now();
      if (delay > 0) {
        timer = window.setTimeout(schedule, Math.min(2147483000, delay + 100));
        return;
      }
      busy = true;
      void changePhase("tick", id!, revision!)
        .then(async (result) => {
          if (!disposed && (!result.ok || result.affected)) await refresh();
        })
        .catch(() => {})
        .finally(() => {
          busy = false;
          if (!disposed) timer = window.setTimeout(schedule, 3000);
        });
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [id, revision, end, refresh]);
  return null;
}

export function PhaseControls() {
  const { active, refresh, stopping, setChangingPhase } = useFocus();
  const {
    t: { timer: t },
  } = useLang();

  const [failed, setFailed] = useState(false);
  const display = useElapsed();
  if (!active) return null;
  const s = active.session,
    phase = s.segments?.at(-1)?.kind ?? "work";
  const worked = workSeconds(s);
  async function run(op: "pause" | "resume" | "finish" | "continue" | "discard") {
    if (op === "discard" && !window.confirm(t.confirm)) return;
    if (stopping) return;
    setChangingPhase(true);
    try {
      const response =
        op === "discard" ? await discardFocus(s.id, s.revision) : await changePhase(op, s.id, s.revision);
      setFailed(!response.ok);
      if (op === "discard" && response.ok && document.fullscreenElement)
        await document.exitFullscreen().catch(() => {});
    } catch {
      setFailed(true);
    }
    try {
      await refresh();
    } finally {
      setChangingPhase(false);
    }
  }
  const action = (op: Parameters<typeof run>[0]) => (
    <button
      type="button"
      className="rounded-xl glass-btn px-3 py-2 text-sm font-semibold disabled:opacity-50"
      disabled={stopping}
      onClick={() => run(op)}
    >
      {t[op]}
    </button>
  );
  return (
    <div className="flex flex-col gap-3 mt-4 text-sm">
      <p className="text-muted tabular-nums">
        {phase === "pause" ? t.paused : t[phase]} · {t.effective}{" "}
        {formatElapsed(s.mode === "clock" ? display : worked)}
      </p>
      {worked >= (s.warning_minutes ?? 120) * 60 && (
        <p role="status" className="text-amber-700 dark:text-amber-300">
          {t.long}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {phase === "pause" ? (
          action("resume")
        ) : phase === "ready" ? (
          action("continue")
        ) : (
          <>
            {action("pause")}
            {phase === "break" ? action("continue") : s.mode !== "clock" && action("finish")}
          </>
        )}
        {action("discard")}
      </div>
      {failed && (
        <p role="alert" className="text-danger">
          {t.error}
        </p>
      )}
    </div>
  );
}

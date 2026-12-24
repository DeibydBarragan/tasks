"use client";
import { toast } from "@heroui/react";
import { useLang } from "@/components/language";
import { useFocus } from "./context";
import { advanceFocus } from "@/actions/focus";

export function useContinuation() {
  const { active, refresh } = useFocus();
  const { t } = useLang();
  return async (id: string, completed: string) => {
    if (active?.session.task_id !== id) return;
    const result = await advanceFocus(id, completed, active.session.id, active.session.revision).catch(
      () => "stopFailed",
    );
    if (result === "stopFailed" || result === "startFailed") toast.danger(t.focus[result]);
    if (result === "changed") toast.warning(t.focus.changed);
    await refresh();
    if (result !== "continued" && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  };
}

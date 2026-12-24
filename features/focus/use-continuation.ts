"use client";
import { toast } from "@heroui/react";
import { useLang } from "@/components/language";
import { useFocus } from "./context";
import { advanceFocus } from "@/actions/focus";

export function useContinuation() {
  const { active, refresh } = useFocus();
  const { lang } = useLang();
  return async (id: string, completed: string) => {
    if (active?.session.task_id !== id) return;
    const result = await advanceFocus(id, completed, active.session.id, active.session.revision).catch(
      () => "stopFailed",
    );
    const es = lang === "es";
    if (result === "stopFailed")
      toast.danger(
        es
          ? "Tarea completada. No se pudo confirmar el cierre del reloj."
          : "Task completed. Could not confirm the timer stopped.",
      );
    if (result === "startFailed")
      toast.danger(
        es
          ? "Sesión cerrada. No se pudo iniciar la siguiente."
          : "Session stopped. Could not start the next one.",
      );
    if (result === "changed")
      toast.warning(es ? "La sesión cambió en otro dispositivo." : "The session changed on another device.");
    await refresh();
    if (result !== "continued" && document.fullscreenElement) await document.exitFullscreen().catch(() => {});
  };
}

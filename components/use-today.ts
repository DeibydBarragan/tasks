"use client";

import { useEffect, useState } from "react";
import { toLocalISODate } from "@/lib/dates";

/**
 * Fecha "hoy" única para todo el cliente: parte del valor del servidor
 * (primer pintado sin parpadeo) y se corrige al montar si el dispositivo
 * dice otro día (pestaña abierta al cruzar medianoche o desfase horario).
 * Así filtros y etiquetas (Hoy/Mañana/Ayer) nunca se desincronizan.
 */
export function useToday(serverToday: string): string {
  const [today, setToday] = useState(serverToday);

  useEffect(() => {
    let timer: number;
    const update = () => {
      const now = new Date();
      setToday(toLocalISODate(now));
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      window.clearTimeout(timer);
      timer = window.setTimeout(update, midnight.getTime() - now.getTime() + 50);
    };
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    const initial = window.setTimeout(update, 0);
    return () => {
      window.clearTimeout(initial);
      window.clearTimeout(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [serverToday]);

  return today;
}

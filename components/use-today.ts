"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { addDaysISO } from "@/lib/dates";
import { localDate, midnight } from "@/lib/time";

export function useToday(serverToday: string, zone: string): string {
  const [today, setToday] = useState(serverToday);

  useEffect(() => {
    let timer: number;
    const update = () => {
      const now = Date.now();
      const day = localDate(zone, now);
      setToday(day);
      window.clearTimeout(timer);
      timer = window.setTimeout(update, midnight(addDaysISO(day, 1), zone) - now + 50);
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
  }, [serverToday, zone]);

  return today;
}

export const TodayContext = createContext<string | null>(null);
export function useProfileDay() {
  const day = useContext(TodayContext);
  return day ?? localDate("UTC");
}

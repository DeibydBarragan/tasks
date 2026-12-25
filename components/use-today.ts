"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { addDaysISO } from "@/lib/dates";
import { localDate, midnight, minutesInDay } from "@/lib/time";

export function useToday(serverToday: string, zone: string) {
  const [today, setToday] = useState({ day: serverToday, clock: "00:00" });

  useEffect(() => {
    let timer: number;
    const update = () => {
      const now = Date.now();
      const day = localDate(zone, now);
      const minutes = minutesInDay(now, zone);
      setToday({
        day,
        clock: [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, "0")).join(":"),
      });
      window.clearTimeout(timer);
      timer = window.setTimeout(
        update,
        Math.min(60000 - (now % 60000), midnight(addDaysISO(day, 1), zone) - now) + 50,
      );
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

export const TodayContext = createContext<{ day: string; clock: string } | null>(null);
export function useProfileDay() {
  const day = useContext(TodayContext);
  return day?.day ?? localDate("UTC");
}

export function useProfileClock() {
  return useContext(TodayContext)?.clock ?? "00:00";
}

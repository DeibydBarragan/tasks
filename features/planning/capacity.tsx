"use client";
import Link from "next/link";
import { useState, useEffect } from "react";
import { useLang } from "@/components/language";
import { getPlanning } from "@/actions/planning";
import { loadDay, type DayLoad, type Planning } from "@/lib/planning";
import { formatHours } from "@/lib/dates";

export function useCapacity(days: string[], revision: unknown) {
  const [result, setResult] = useState<{ key: string; revision: unknown; data: Planning | null }>();
  const key = days.join(",");
  useEffect(() => {
    let active = true;
    const dates = key.split(",");
    getPlanning(dates[0], dates[dates.length - 1])
      .then((data) => {
        if (active) setResult({ key, revision, data });
      })
      .catch(() => {
        if (active) setResult({ key, revision, data: null });
      });
    return () => {
      active = false;
    };
  }, [key, revision]);
  if (!result || result.key !== key || revision !== result.revision) return undefined;
  if (!result.data) return null;
  const data = result.data;
  return Object.fromEntries(days.map((day) => [day, loadDay(data, day)]));
}
export function PlannerLink({ day }: { day: string }) {
  const { t } = useLang();
  return (
    <Link href={"/agenda?day=" + day} className="text-sm font-semibold text-accent hover:underline">
      {t.planning.agenda}
    </Link>
  );
}
export function Capacity({ load, compact = false }: { load: DayLoad; compact?: boolean }) {
  const {
    lang,
    t: { planning: p },
  } = useLang();
  const color =
    load.status === "high"
      ? "text-amber-700 dark:text-amber-300"
      : load.status === "excess" || load.status === "outside"
        ? "text-danger"
        : load.status === "rest"
          ? "text-muted"
          : "text-teal-700 dark:text-teal-300";
  const hours = (minutes: number) => formatHours(minutes / 60, lang);
  const label = p[load.status] + " · " + hours(load.minutes) + " / " + hours(load.limit);
  return (
    <span className={"block min-w-0 text-[11px] leading-4 tabular-nums " + color} title={label}>
      <span className={compact ? "sr-only sm:not-sr-only" : ""}>{label}</span>
      <span className="block h-1 mt-1 w-full rounded-full bg-current/10 overflow-hidden">
        <span
          className="block h-full bg-current rounded-full"
          style={{
            width:
              Math.min(100, load.limit ? (100 * load.minutes) / load.limit : load.minutes ? 100 : 0) + "%",
          }}
        />
      </span>
      {load.overlap && <span className="block text-danger font-semibold">{p.overlap}</span>}
      {!compact && (
        <span className="block text-muted">
          {load.unallocated > 0 && (
            <span className="block">
              {p.unallocated} · {hours(load.unallocated)}
            </span>
          )}
          {load.unknown > 0 && (
            <span className="block">
              {p.unknown} · {load.unknown}
            </span>
          )}
        </span>
      )}
    </span>
  );
}

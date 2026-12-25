"use client";
import { Capacity, PlannerLink, useCapacity } from "@/features/planning/capacity";
import { taskDays } from "@/lib/schedule";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { GlassModal } from "@/components/ui/glass-modal";
import { TaskFormModal, priorityColor } from "@/features/tasks/task-form-modal";
import { TaskListGroup } from "@/features/tasks/task-list-group";
import { useLang } from "@/components/language";
import { useProfileDay } from "@/components/use-today";
import { FadeIn } from "@/components/ui/animated";
import type { Task, TaskList } from "@/lib/types";
import { applyTaskFilters } from "@/lib/task-filters";
import { useScopedTasks } from "@/features/tasks/use-scoped-tasks";
import { addDaysISO, monthRange, longDateLabel, monthYearLabel } from "@/lib/dates";
import type { Lang } from "@/lib/i18n/dictionaries";

function weekdayNames(lang: Lang): string[] {
  if (lang === "en") return ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  return ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
}

function monthCells(year: number, month: number) {
  const { from, to } = monthRange(year, month);
  const cells: string[] = [];
  for (let iso = from; iso <= to; iso = addDaysISO(iso, 1)) cells.push(iso);
  return cells;
}

export function CalendarView({
  lists,
  tasks: initial,
  today: serverToday,
}: {
  lists: TaskList[];
  tasks: Task[];
  today: string;
}) {
  const { lang, t } = useLang();
  const today = useProfileDay();
  const [ym, setYm] = useState(() => ({
    y: Number(today.slice(0, 4)),
    m: Number(today.slice(5, 7)) - 1,
  }));
  const tasks = useScopedTasks(
    initial,
    serverToday.slice(0, 7),
    ym.y + "-" + String(ym.m + 1).padStart(2, "0"),
    monthRange(ym.y, ym.m),
  );
  const [selected, setSelected] = useState<string | null>(null);

  const listById = useMemo(() => new Map(lists.map((l) => [l.id, l])), [lists]);

  const byDate = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of tasks) {
      for (const day of taskDays(task)) {
        if (!map.has(day)) map.set(day, []);
        map.get(day)!.push(task);
      }
    }
    return map;
  }, [tasks]);

  const cells = useMemo(() => monthCells(ym.y, ym.m), [ym]);

  const capacity = useCapacity(cells, initial);
  const monthLabel = monthYearLabel(ym.y, ym.m, lang);

  const selectedTasks = useMemo(
    () =>
      selected
        ? applyTaskFilters(byDate.get(selected) ?? [], {
            query: "",
            showCompleted: true,
            sort: "priority",
            lang,
          })
        : [],
    [selected, byDate, lang],
  );

  const selectedLabel = selected ? longDateLabel(selected, lang) : "";
  const WEEKDAYS = weekdayNames(lang);

  function shift(delta: number) {
    setYm((prev) => {
      const d = new Date(prev.y, prev.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  }

  function dotColor(task: Task): string {
    const l = task.list_id ? listById.get(task.list_id) : undefined;
    return l?.color ?? priorityColor(task.priority);
  }

  return (
    <div className="flex flex-col gap-5">
      <FadeIn>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-balance">{t.calendar.title}</h1>
            <p className="mt-1 text-sm text-muted">{t.calendar.subtitle}</p>
            <PlannerLink
              day={
                cells.includes(today)
                  ? today
                  : (cells.find((d) => Number(d.slice(5, 7)) === ym.m + 1) ?? today)
              }
            />
            {capacity === null && <p role="alert">{t.focus.rangeError}</p>}
          </div>
          <span className="flex items-center gap-1">
            <button
              type="button"
              aria-label={t.calendar.prevMonth}
              onClick={() => shift(-1)}
              className="flex h-9 w-9 items-center justify-center rounded-xl glass-btn text-muted hover:text-foreground cursor-pointer"
            >
              <ChevronLeft size={17} />
            </button>
            <button
              type="button"
              onClick={() => setYm({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 })}
              className="h-9 rounded-xl glass-btn px-3 text-xs font-semibold text-muted hover:text-foreground cursor-pointer capitalize"
            >
              {monthLabel}
            </button>
            <button
              type="button"
              aria-label={t.calendar.nextMonth}
              onClick={() => shift(1)}
              className="flex h-9 w-9 items-center justify-center rounded-xl glass-btn text-muted hover:text-foreground cursor-pointer"
            >
              <ChevronRight size={17} />
            </button>
          </span>
        </div>
      </FadeIn>

      <FadeIn delay={0.05}>
        <div className="rounded-2xl border border-border bg-surface p-3 sm:p-4">
          <div className="grid grid-cols-7 gap-1">
            {WEEKDAYS.map((w) => (
              <span
                key={w}
                className="pb-1 text-center text-[11px] font-semibold uppercase tracking-wide text-muted"
              >
                {w}
              </span>
            ))}
            {cells.map((iso) => {
              const adjacent = Number(iso.slice(5, 7)) !== ym.m + 1;
              const dayTasks = byDate.get(iso) ?? [];
              const pending = dayTasks.filter((task) => task.status !== "completed");
              const done = dayTasks.filter((task) => task.status === "completed");
              const isToday = iso === today;
              const isSelected = iso === selected;
              const dayNum = Number(iso.slice(8, 10));
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setSelected(iso)}
                  aria-label={`${longDateLabel(iso, lang)}: ${pending.length} ${t.all.pendingPl}, ${done.length} ${t.all.donePl}`}
                  className={`flex min-h-14 cursor-pointer flex-col items-center gap-1 rounded-xl p-1.5 transition-all sm:min-h-16 ${
                    isSelected
                      ? "bg-accent/15 ring-2 ring-accent"
                      : "hover:bg-white/20 dark:hover:bg-white/10"
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                      isToday
                        ? "bg-accent text-accent-foreground"
                        : adjacent
                          ? "text-muted"
                          : pending.length > 0 && iso < today
                            ? "text-danger"
                            : "text-foreground"
                    }`}
                  >
                    {dayNum}
                  </span>
                  {capacity?.[iso] && (
                    <span className="w-full">
                      <Capacity compact load={capacity[iso]} />
                    </span>
                  )}
                  <span className="flex h-2 items-center gap-1">
                    {pending.slice(0, 4).map((task) => (
                      <span
                        key={task.id}
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: dotColor(task) }}
                      />
                    ))}
                    {done.length > 0 && <span className="h-1.5 w-1.5 rounded-full bg-muted opacity-60" />}
                    {pending.length > 4 && (
                      <span className="text-[9px] text-muted">+{pending.length - 4}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </FadeIn>

      {/* Panel del día seleccionado */}
      <GlassModal
        isOpen={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? t.calendar.dayTasks : ""}
        subtitle={selectedLabel}
        maxWidth="lg"
      >
        {selected && (
          <div className="flex flex-col gap-4">
            {capacity?.[selected] && <Capacity load={capacity[selected]} />}
            <div className="flex items-center justify-between gap-2">
              <PlannerLink day={selected} />
              <TaskFormModal
                lists={lists}
                tasks={tasks}
                defaultScheduledDate={selected}
                triggerLabel={`${t.calendar.addOn} ${Number(selected.slice(8, 10))}`}
              />
            </div>
            {selectedTasks.length === 0 ? (
              <div className="rounded-2xl border border-border bg-surface p-8 text-center">
                <p className="text-4xl" aria-hidden>
                  ○
                </p>
                <p className="mt-2 font-medium">{t.calendar.freeDay}</p>
                <p className="mt-1 text-sm text-muted">{t.calendar.freeHint}</p>
              </div>
            ) : (
              <TaskListGroup tasks={selectedTasks} lists={lists} allTasks={tasks} />
            )}
          </div>
        )}
      </GlassModal>
    </div>
  );
}

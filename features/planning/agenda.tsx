"use client";
import Link from "next/link";
import { useMemo, useState, useRef, useEffect } from "react";
import { ChevronLeft, ChevronRight, GripHorizontal, Plus } from "lucide-react";
import { useLang } from "@/components/language";
import { addDaysISO } from "@/lib/dates";
import { weekLabel, localTime } from "@/lib/time";
import { loadDay, clock, type Block, type Planning } from "@/lib/planning";
import { Capacity } from "./capacity";
import { Availability, BlockEditor, draftFor, primary, secondary, type Draft } from "./editor";

export function Agenda({ first, today, data }: { first: string; today: string; data: Planning }) {
  const { lang, t } = useLang(),
    p = t.planning;
  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => loadDay(data, addDaysISO(first, i))),
    [first, data],
  );
  const [draft, setDraft] = useState<Draft>();
  const [settings, setSettings] = useState(false);
  const [marker, setMarker] = useState("");
  const [error, setError] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const drag = useRef<{ block: Block; resize: boolean } | null>(null);
  const earliest = Math.min(480, ...days.flatMap((d) => d.parts.map((s) => s.start)));
  useEffect(() => {
    if (grid.current) grid.current.scrollTop = Math.max(0, earliest - 60);
  }, [earliest]);
  function create(day: string, minutes = 540) {
    setError(false);
    setDraft({ day, time: clock(minutes), duration: 60 });
  }
  function position(e: React.DragEvent<HTMLDivElement> | React.MouseEvent<HTMLDivElement>) {
    return Math.max(
      0,
      Math.min(1425, Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / 15) * 15),
    );
  }
  function drop(day: string, minute: number) {
    const item = drag.current;
    if (!item) return;
    const { block, resize } = item;
    const original = draftFor(block, data.zone);
    try {
      const duration = resize
        ? (localTime(day, clock(minute), data.zone) - Date.parse(block.starts_at)) / 60000
        : original.duration;
      if (duration < 1 || duration > 10080) throw Error();
      setError(false);
      setDraft(resize ? { ...original, duration } : { ...original, day, time: clock(minute) });
    } catch {
      setError(true);
    }
  }
  function draggable(block: Block, resize: boolean) {
    return {
      draggable: true,
      onDragStart: (e: React.DragEvent) => {
        e.stopPropagation();
        drag.current = { block, resize };
        e.dataTransfer.setData("text/plain", block.id);
        e.dataTransfer.effectAllowed = "move";
      },
      onDragEnd: () => {
        drag.current = null;
        setMarker("");
      },
    };
  }
  const label = (day: string) =>
    new Intl.DateTimeFormat(lang, { weekday: "short", day: "numeric", timeZone: "UTC" }).format(
      new Date(day),
    );
  const current = days.find((d) => d.day === today);
  return (
    <div className="flex flex-col gap-4 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{p.agenda}</h1>
          <p className="text-sm text-muted mt-1">
            {weekLabel(first, lang)} · {data.zone}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={secondary} onClick={() => setSettings(true)}>
            {p.days}
          </button>
          <button className={primary} onClick={() => create(current?.day ?? first)}>
            {p.newBlock}
          </button>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Link className="text-sm text-accent hover:underline" href="/calendario">
          {t.calendar.title}
        </Link>
        <div className="flex gap-1">
          <Link className={secondary} aria-label={p.prev} href={"/agenda?day=" + addDaysISO(first, -7)}>
            <ChevronLeft size={18} />
          </Link>
          <Link className={secondary} href="/agenda">
            {t.focus.thisWeek}
          </Link>
          <Link className={secondary} aria-label={p.next} href={"/agenda?day=" + addDaysISO(first, 7)}>
            <ChevronRight size={18} />
          </Link>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-danger">
          {p.invalid}
        </p>
      )}
      <div
        ref={grid}
        className="isolate overflow-auto rounded-2xl border border-border bg-surface max-h-[68vh] custom-scrollbar"
      >
        <div className="min-w-[980px]">
          <div className="sticky top-0 z-20 grid grid-cols-[52px_repeat(7,minmax(0,1fr))] bg-background border-b border-border">
            <span className="text-xs text-muted self-center text-center">{p.hours}</span>
            {days.map((d) => (
              <button
                key={d.day}
                onClick={() => create(d.day)}
                className={
                  "border-l border-border text-left px-2 py-3 hover:bg-accent/10 " +
                  (d.day === today ? "bg-accent/5" : "")
                }
              >
                <span
                  className={
                    "mb-2 flex items-center justify-between capitalize text-sm font-semibold " +
                    (d.day === today ? "text-accent" : "")
                  }
                >
                  {label(d.day)}
                  <Plus size={14} />
                </span>
                <Capacity load={d} />
              </button>
            ))}
          </div>
          <div className="grid grid-cols-[52px_repeat(7,minmax(0,1fr))]">
            <div className="sticky left-0 bg-background z-10">
              {Array.from({ length: 24 }, (_, h) => (
                <div key={h} className="h-[60px] pr-2 text-right text-[11px] tabular-nums text-muted">
                  {clock(h * 60)}
                </div>
              ))}
            </div>
            {days.map((d) => {
              const conflicts = d.parts.filter((s) => s.overlap);
              return (
                <div
                  key={d.day}
                  className="relative border-l border-border h-[1440px] cursor-crosshair"
                  style={{
                    backgroundImage:
                      "repeating-linear-gradient(to bottom,var(--border) 0 1px,transparent 1px 60px)",
                  }}
                  onClick={(e) => {
                    if (e.target === e.currentTarget) create(d.day, position(e));
                  }}
                  onDragOver={(e) => {
                    if (drag.current) {
                      e.preventDefault();
                      setMarker(d.day + " " + position(e));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    drop(d.day, position(e));
                    setMarker("");
                  }}
                >
                  {marker.startsWith(d.day) && (
                    <div
                      className="absolute inset-x-0 border-t-2 border-accent text-xs font-semibold text-accent bg-background z-10 pointer-events-none"
                      style={{ top: Number(marker.slice(11)) }}
                    >
                      {clock(Number(marker.slice(11)))}
                    </div>
                  )}
                  {d.parts.map((part) => {
                    const { block: b, start, end, overlap } = part;
                    const title = b.title ?? p[b.kind];
                    const width = overlap ? 100 / conflicts.length : 100;
                    return (
                      <div
                        key={b.id}
                        style={{
                          top: start,
                          height: Math.max(22, end - start),
                          width: width + "%",
                          left: (overlap ? conflicts.indexOf(part) * width : 0) + "%",
                        }}
                        className="absolute px-0.5"
                      >
                        <button
                          type="button"
                          {...draggable(b, false)}
                          onClick={() => setDraft(draftFor(b, data.zone))}
                          title={title + " · " + clock(start) + " – " + clock(end)}
                          className={
                            "relative flex h-full w-full cursor-grab flex-col overflow-hidden rounded-lg border-l-[3px] px-1.5 text-left text-xs hover:brightness-95 " +
                            (overlap
                              ? "bg-orange-100 text-orange-950 border-orange-500 dark:bg-orange-950 dark:text-orange-100"
                              : b.kind === "break"
                                ? "bg-teal-100 text-teal-950 border-teal-500 dark:bg-teal-950 dark:text-teal-100"
                                : "bg-blue-100 text-blue-950 border-accent dark:bg-blue-950 dark:text-blue-100")
                          }
                        >
                          <span className="truncate w-full font-semibold">{title}</span>
                          <span className="whitespace-nowrap tabular-nums text-[10px]">
                            {clock(start)} – {clock(end)}
                          </span>
                          <span
                            {...draggable(b, true)}
                            title={p.resize}
                            className="absolute inset-x-0 bottom-0 flex cursor-ns-resize justify-center"
                          >
                            <GripHorizontal size={13} />
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="divide-y divide-border">
        {days
          .filter((d) => d.parts.length)
          .map((d) => (
            <section key={d.day} className="py-3 flex flex-wrap items-center gap-2">
              <h2 className="w-24 text-sm font-semibold capitalize">{label(d.day)}</h2>
              {d.parts.map(({ block: b, start, end }) => (
                <button key={b.id} onClick={() => setDraft(draftFor(b, data.zone))} className={secondary}>
                  <span className="text-muted tabular-nums">
                    {clock(start)} – {clock(end)}
                  </span>{" "}
                  · {b.title ?? p[b.kind]}
                </button>
              ))}
            </section>
          ))}
      </div>
      {draft && <BlockEditor draft={draft} zone={data.zone} close={() => setDraft(undefined)} />}
      {settings && <Availability first={first} data={data} close={() => setSettings(false)} />}
    </div>
  );
}

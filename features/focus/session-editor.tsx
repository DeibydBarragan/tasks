"use client";
import { useState, useTransition, useRef } from "react";
import { Temporal } from "@js-temporal/polyfill";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useLang } from "@/components/language";
import { reviseSession } from "@/actions/focus";
import type { FocusSessionRow } from "./focus-week";
import type { Segment } from "@/lib/focus-timer";

const input = "w-full mt-1 rounded-xl px-2 py-2 glass-input text-sm";
const button = "px-3 py-2 rounded-xl text-sm font-medium glass-btn disabled:opacity-50";
function local(iso: string, zone: string) {
  return Temporal.Instant.from(iso)
    .toZonedDateTimeISO(zone)
    .toPlainDateTime()
    .toString({ smallestUnit: "second" });
}
function instant(value: string, zone: string, original?: string | null) {
  const time = Temporal.PlainDateTime.from(value);
  if (original && time.equals(Temporal.PlainDateTime.from(local(original, zone)))) return original;
  return time.toZonedDateTime(zone, { disambiguation: "reject" }).toInstant().toString();
}

export function SessionEditor({ row, zone, done }: { row: FocusSessionRow; zone: string; done: () => void }) {
  const { t } = useLang();
  const startRef = useRef<HTMLInputElement>(null);
  const [task, setTask] = useState(row.task_id);
  const [parts, setParts] = useState(() =>
    row.segments!.map((s) => ({ kind: s.kind, end: local(s.end!, zone), original: s.end })),
  );
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  function save(fd: FormData, split: boolean) {
    start(async () => {
      setError("");
      try {
        if (!split && !parts.some((p) => p.kind === "work")) throw Error();
        const key = { id: row.id, revision: row.revision };
        let boundary = instant(String(fd.get("start")), zone, row.segments![0].start);
        const result = await reviseSession(
          split
            ? { ...key, at: instant(String(fd.get("split")), zone) }
            : {
                ...key,
                task_id: task,
                note: fd.get("note"),
                segments: parts.map((p) => {
                  const end = instant(p.end, zone, p.original);
                  if (Temporal.Instant.compare(boundary, end) > 0) throw Error();
                  const part = { kind: p.kind, start: boundary, end };
                  boundary = end;
                  return part;
                }),
              },
        );
        if (!result.ok) {
          setError(result.error === "conflict" ? t.focus.changed : t.timer.invalid);
          return;
        }
        done();
      } catch {
        setError(t.timer.invalid);
      }
    });
  }
  function bisect(index: number) {
    try {
      const a = Temporal.Instant.from(
        instant(index ? parts[index - 1].end : startRef.current!.value, zone),
      ).epochMilliseconds;
      const b = Temporal.Instant.from(instant(parts[index].end, zone)).epochMilliseconds;
      if (b - a < 2000) throw Error();
      const next = parts.slice();
      next.splice(index, 0, {
        kind: parts[index].kind,
        end: local(new Date((a + b) / 2).toISOString(), zone),
        original: null,
      });
      setParts(next);
      setError("");
    } catch {
      setError(t.timer.invalid);
    }
  }
  return (
    <form
      className="text-sm flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save(new FormData(e.currentTarget), false);
      }}
    >
      <h3 className="font-semibold">
        {t.timer.edit} · {zone}
      </h3>
      <SearchableSelect
        taskMode="all"
        label={t.focus.pickTask}
        options={row.task_id ? [{ id: row.task_id, label: row.tasks?.title ?? t.focus.noTask }] : []}
        value={task}
        onChange={setTask}
        placeholder={t.focus.noTask}
        searchPlaceholder={t.task.searchTask}
      />
      <label>
        {t.timer.note}
        <textarea maxLength={500} className={input} name="note" defaultValue={row.note ?? ""} />
      </label>
      <label>
        {t.planning.start}
        <input
          ref={startRef}
          className={input}
          name="start"
          type="datetime-local"
          step="1"
          required
          defaultValue={local(row.segments![0].start, zone)}
        />
      </label>
      {parts.map((part, i) => (
        <div key={i} className="border-t border-border pt-2">
          <div className="flex items-end gap-2 flex-wrap">
            <select
              aria-label={t.timer.mode + " " + (i + 1)}
              className="rounded-xl glass-input p-2"
              value={part.kind}
              onChange={(e) =>
                setParts(
                  parts.map((p, j) => (i === j ? { ...p, kind: e.target.value as Segment["kind"] } : p)),
                )
              }
            >
              {(["work", "pause", "break", "ready"] as const).map((k) => (
                <option key={k} value={k}>
                  {k === "pause" ? t.timer.paused : t.timer[k]}
                </option>
              ))}
            </select>
            <label className="flex-1">
              {t.planning.end}
              <input
                type="datetime-local"
                step="1"
                className={input}
                required
                value={part.end}
                onChange={(e) => setParts(parts.map((p, j) => (i === j ? { ...p, end: e.target.value } : p)))}
              />
            </label>
          </div>
          <div className="mt-2 flex gap-2">
            <button type="button" className="text-accent text-xs" onClick={() => bisect(i)}>
              {t.timer.add}
            </button>
            {parts.length > 1 && (
              <button
                type="button"
                className="text-danger text-xs"
                onClick={() => setParts(parts.filter((_, j) => j !== i))}
              >
                {t.timer.delete}
              </button>
            )}
          </div>
        </div>
      ))}
      <button className={button} disabled={pending}>
        {t.planning.save}
      </button>
      <details className="border-t border-border pt-3">
        <summary className="cursor-pointer font-semibold">{t.timer.split}</summary>
        <label>
          {t.timer.splitAt}
          <input name="split" type="datetime-local" step="1" className={input} />
        </label>
        <button
          type="button"
          className={button + " mt-2"}
          disabled={pending}
          onClick={(e) => save(new FormData(e.currentTarget.form!), true)}
        >
          {t.timer.split}
        </button>
      </details>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </form>
  );
}

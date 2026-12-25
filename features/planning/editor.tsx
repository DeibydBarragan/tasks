"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { GlassModal } from "@/components/ui/glass-modal";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useLang } from "@/components/language";
import { changeBlock, planTask, saveAvailability } from "@/actions/planning";
import type { Block, Planning } from "@/lib/planning";
import { localTime, localDate, minutesInDay } from "@/lib/time";
import { addDaysISO } from "@/lib/dates";
import { clock } from "@/lib/planning";

export const field = "glass-input rounded-xl px-3 py-2 block w-full text-sm mt-1";
export const primary =
  "rounded-xl px-4 py-2 bg-accent text-accent-foreground text-sm font-semibold disabled:opacity-60";
export const secondary = "rounded-xl px-3 py-2 glass-btn text-sm font-medium";
export type Draft = { block?: Block; day: string; time: string; duration: number };
export function draftFor(block: Block, zone: string): Draft {
  const start = Date.parse(block.starts_at);
  return {
    block,
    day: localDate(zone, start),
    time: clock(minutesInDay(start, zone)),
    duration: (Date.parse(block.ends_at) - start) / 60000,
  };
}

export function BlockEditor({ draft, zone, close }: { draft: Draft; zone: string; close: () => void }) {
  const { t } = useLang(),
    p = t.planning;
  const { block } = draft;
  const router = useRouter();
  const [kind, setKind] = useState(block?.kind ?? "work");
  const [task, setTask] = useState(block?.task_id ? { id: block.task_id, title: block.title ?? "" } : null);
  const [duration, setDuration] = useState(String(draft.duration));
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const request = useRef(0);
  const [fetching, setFetching] = useState(false);
  function choose(id: string | null) {
    const seq = ++request.current;
    setTask(null);
    setFetching(!!id);
    setError("");
    if (!id) return;
    planTask(id)
      .then((value) => {
        if (seq !== request.current) return;
        setTask(value);
        if (value.estimated_hours)
          setDuration(String(Math.min(10080, Math.round(value.estimated_hours * 60))));
      })
      .catch(() => {
        if (seq === request.current) setError("conflict");
      })
      .finally(() => {
        if (seq === request.current) setFetching(false);
      });
  }
  function submit(fd: FormData, remove = false) {
    start(async () => {
      try {
        const id = block?.id,
          version = block?.version;
        const date = String(fd.get("date")),
          time = String(fd.get("time"));
        const a = remove ? 0 : localTime(date, time, zone);
        const result = await changeBlock(
          remove
            ? { id, version, remove: true }
            : {
                id,
                version,
                task_id: kind === "work" ? (task?.id ?? null) : null,
                kind,
                starts_at: new Date(a).toISOString(),
                ends_at: new Date(a + Number(duration) * 60000).toISOString(),
                all: fd.has("all"),
                allow_overlap: error === "overlap",
              },
        );
        if (result !== "ok") {
          setError(result);
          return;
        }
        close();
        if (!remove && date !== draft.day) router.push("/agenda?day=" + date);
        else router.refresh();
      } catch {
        setError("invalid");
      }
    });
  }
  return (
    <GlassModal isOpen onClose={close} title={block ? p.editBlock : p.newBlock} subtitle={zone} maxWidth="md">
      <form
        className="flex flex-col gap-4 text-sm"
        onChange={() => setError("")}
        onSubmit={(e) => {
          e.preventDefault();
          submit(new FormData(e.currentTarget));
        }}
      >
        <div className="grid grid-cols-2 gap-1">
          {(["work", "break"] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => {
                setError("");
                setKind(k);
              }}
              className={kind === k ? primary : secondary}
            >
              {p[k]}
            </button>
          ))}
        </div>
        {kind === "work" && (
          <SearchableSelect
            label={t.focus.pickTask}
            value={task?.id ?? null}
            options={task ? [{ id: task.id, label: task.title }] : []}
            placeholder={t.focus.noTask}
            searchPlaceholder={t.task.searchTask}
            taskMode="pending"
            onChange={choose}
          />
        )}
        <div className="grid grid-cols-2 gap-3">
          <label>
            {t.task.scheduledDate}
            <input type="date" name="date" required className={field} defaultValue={draft.day} />
          </label>
          <label>
            {p.start}
            <input type="time" name="time" required className={field} defaultValue={draft.time} />
          </label>
        </div>
        <label>
          {p.duration}
          <input
            name="minutes"
            type="number"
            required
            min={1}
            max={10080}
            className={field}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
        </label>
        {block?.task_id && task?.id === block.task_id && kind === "work" && (
          <label>
            <input type="checkbox" name="all" /> {p.all}
          </label>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error === "overlap" ? p.collision : error === "conflict" ? p.conflict : p.invalid}
          </p>
        )}
        <div className="flex justify-between gap-2">
          {block && (
            <button
              type="button"
              className="text-danger"
              disabled={pending}
              onClick={() => {
                if (window.confirm(p.confirm)) submit(new FormData(), true);
              }}
            >
              {p.remove}
            </button>
          )}
          <button type="submit" className={primary + " ml-auto"} disabled={pending || fetching}>
            {error === "overlap" ? p.allow : p.save}
          </button>
        </div>
      </form>
    </GlassModal>
  );
}

export function Availability({ data, close, first }: { data: Planning; close: () => void; first: string }) {
  const { t, lang } = useLang(),
    p = t.planning;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState("");
  const names = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(lang, { weekday: "long", timeZone: "UTC" }).format(Date.UTC(2024, 0, 7 + i)),
  );
  return (
    <GlassModal isOpen onClose={close} title={p.days} maxWidth="md">
      <form
        className="flex flex-col gap-4 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const ok = await saveAvailability({
              week_day: Number(fd.get("week")),
              hours_minutes: names.map((_, i) => Math.round(Number(fd.get("d" + i)) * 60)),
              special: day || null,
              override_minutes: fd.get("hours") ? Math.round(Number(fd.get("hours")) * 60) : null,
            }).catch(() => false);
            if (ok) {
              close();
              router.refresh();
            } else setFailed(true);
          });
        }}
      >
        <label>
          {p.first}
          <select name="week" defaultValue={data.weekStart} className={field}>
            {names.map((n, i) => (
              <option key={n} value={i}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="grid grid-cols-3 gap-2">
          <legend className="mb-2 font-semibold">{p.perDay}</legend>
          {names.map((_, i) => {
            const j = (i + data.weekStart) % 7;
            return (
              <label className="capitalize" key={j}>
                {names[j]}
                <input
                  type="number"
                  required
                  step="any"
                  min={0}
                  max={24}
                  className={field}
                  name={"d" + j}
                  defaultValue={data.availability[j] / 60}
                />
              </label>
            );
          })}
        </fieldset>
        <div className="grid grid-cols-2 gap-2">
          <label>
            {p.exception}
            <input
              type="date"
              className={field}
              value={day}
              min={first}
              max={addDaysISO(first, 6)}
              onChange={(e) => setDay(e.target.value)}
            />
          </label>
          <label>
            {p.hours}
            <input
              key={day}
              type="number"
              min={0}
              max={24}
              step="any"
              disabled={!day}
              name="hours"
              className={field}
              defaultValue={data.exceptions[day] != null ? data.exceptions[day] / 60 : ""}
            />
          </label>
        </div>
        <p className="text-xs text-muted">{p.clear}</p>
        {failed && <p role="alert">{t.task.saveFail}</p>}
        <button className={primary} disabled={pending}>
          {p.save}
        </button>
      </form>
    </GlassModal>
  );
}

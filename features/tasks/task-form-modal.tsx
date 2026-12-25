"use client";
import { afterDeadline } from "@/lib/schedule";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Button, Input, Label, Spinner, TextField } from "@heroui/react";
import { CalendarClock, Check, Flag, Plus, Trash2 } from "lucide-react";
import { GlassModal } from "@/components/ui/glass-modal";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { taskSaveError } from "@/features/tasks/save-error";
import { useLang } from "@/components/language";
import type { PriorityLevel, Task, TaskList } from "@/lib/types";
import { createTask, getTaskReminders, updateTask, readCurrentTask } from "@/actions/tasks";

import { priorityColor } from "./task-labels";
import { toISOWithOffset, toLocalInputValue } from "./reminder-time";
export { priorityColor, TaskListBadge } from "./task-labels";

const PRIORITY_VALUES: PriorityLevel[] = [1, 2, 3, 4];

export function TaskFormModal(props: Parameters<typeof TaskDraft>[0]) {
  return <TaskDraft key={props.initial?.id ?? "new"} {...props} />;
}
function TaskDraft({
  lists,
  tasks,
  initial,
  onDone,
  triggerLabel,
  trigger,
  defaultListId,
  defaultScheduledDate,
  defaultUrgent,
  defaultImportant,
}: {
  lists: TaskList[];
  tasks: Task[];
  initial?: Task;
  onDone?: () => void;
  triggerLabel?: string;
  trigger?: React.ReactNode;
  defaultListId?: string | null;
  defaultScheduledDate?: string | null;
  defaultUrgent?: boolean;
  defaultImportant?: boolean;
}) {
  const { t } = useLang();
  const [conflict, setConflict] = useState<Task | null>(null);
  const [warning, setWarning] = useState(false);
  const [snapshot, setSnapshot] = useState<Task>();
  const [isOpen, setIsOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();

  const [listId, setListId] = useState<string | null>(initial?.list_id ?? defaultListId ?? null);
  const [priority, setPriority] = useState<PriorityLevel>(initial?.priority ?? 4);
  const [urgent, setUrgent] = useState(initial?.is_urgent ?? defaultUrgent ?? false);
  const [important, setImportant] = useState(initial?.is_important ?? defaultImportant ?? false);
  const [previousChanged, setPreviousChanged] = useState(false);
  const [previousTaskId, setPreviousTaskId] = useState<string | null>(() => {
    if (!initial) return null;
    return tasks.find((t) => t.next_task_id === initial.id)?.id ?? null;
  });
  const [items, setItems] = useState<{ id: string; text: string; done: boolean }[]>(
    (initial?.checklist ?? []).map((c) => ({ ...c })),
  );
  const [rems, setRems] = useState<
    { id: string; at: string; anchor: string; minutes: number; sent?: boolean; original?: string }[]
  >([]);
  const [remsLoaded, setRemsLoaded] = useState(false);

  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [draftId, setDraftId] = useState("");
  const [version, setVersion] = useState<string>();
  const initialId = initial?.id;
  function open() {
    resetDraft(initial);
  }
  function resetDraft(initial?: Task) {
    setSnapshot(initial);
    setWarning(!!initial && afterDeadline(initial));
    setConflict(null);
    setDraftId(crypto.randomUUID());
    setPreviousChanged(false);
    setVersion(initial?.updated_at);
    setListId(initial?.list_id ?? defaultListId ?? null);
    setPriority(initial?.priority ?? 4);
    setUrgent(initial?.is_urgent ?? defaultUrgent ?? false);
    setImportant(initial?.is_important ?? defaultImportant ?? false);
    setPreviousTaskId(tasks.find((t) => t.next_task_id === initialId)?.id ?? null);
    setItems(initial?.checklist.map((i) => ({ ...i })) ?? []);
    setRems([]);
    setRemsLoaded(false);

    setFailed(false);
    setError(undefined);
    setIsOpen(true);
  }
  useEffect(() => {
    if (!isOpen) return;
    let current = true;
    Promise.resolve(initialId ? getTaskReminders(initialId) : null)
      .then((result) => {
        if (!current) return;
        if (result && !result.ok) {
          setFailed(true);
          return;
        }

        setRems(
          result?.data.map((r) => ({
            id: r.id,
            at: toLocalInputValue(r.remind_at),
            original: r.remind_at,
            anchor: r.anchor,
            minutes: r.minutes_before ?? 15,
            sent: r.sent,
          })) ?? [],
        );
        setRemsLoaded(true);
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [isOpen, initialId, attempt]);
  const listOptions = useMemo(
    () =>
      lists.map((l) => ({
        id: l.id,
        label: l.name,
        color: l.color,
        icon: l.icon,
      })),
    [lists],
  );

  const downstreamIds = useMemo(() => {
    if (!initial) return new Set<string>();
    const set = new Set<string>([initial.id]);
    const byId = new Map(tasks.map((t) => [t.id, t]));
    let cur = initial.next_task_id;
    while (cur && !set.has(cur)) {
      set.add(cur);
      cur = byId.get(cur)?.next_task_id ?? null;
    }
    return set;
  }, [initial, tasks]);

  const previousTaskOptions = useMemo(
    () =>
      tasks
        .filter((t) => t.id === previousTaskId)
        .map((t) => {
          const l = lists.find((x) => x.id === t.list_id);
          return {
            id: t.id,
            label: t.title,
            sublabel: l?.name,
            color: l?.color,
            icon: l?.icon,
          };
        }),
    [tasks, previousTaskId, lists],
  );

  function handle(fd: FormData) {
    if (!remsLoaded || pending) return;
    if (version) fd.set("version", version);
    else fd.set("draft_id", draftId);
    fd.set("list_id", listId || "");
    fd.set("priority", String(priority));
    fd.set("is_urgent", urgent ? "1" : "");
    fd.set("is_important", important ? "1" : "");
    if (previousChanged) fd.set("previous_task_id", previousTaskId || "");
    fd.set("checklist", JSON.stringify(items.filter((it) => it.text.trim().length > 0)));
    fd.set(
      "reminders",
      JSON.stringify(
        rems.map((r) => ({
          id: r.original ? r.id : null,
          anchor: r.sent ? "absolute" : r.anchor,
          minutes_before: r.sent || r.anchor === "absolute" ? null : r.minutes,
          at: r.original && toLocalInputValue(r.original) === r.at ? r.original : toISOWithOffset(r.at),
        })),
      ),
    );

    startTransition(async () => {
      setError(undefined);
      const res = await (initial ? updateTask(initial.id, fd) : createTask(fd)).catch(() => ({
        error: navigator.onLine === false ? "offline" : "network",
      }));
      if (res?.error) {
        if (initial && res.error === "conflict") {
          const latest = await readCurrentTask(initial.id).catch(() => null);
          setConflict(latest);
        }
        setError(res.error);
      } else {
        setIsOpen(false);
        onDone?.();
      }
    });
  }

  return (
    <>
      {trigger ? (
        <span
          role="button"
          tabIndex={0}
          aria-label={initial ? `${t.task.editAria} ${initial.title}` : t.task.new}
          onClick={open}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              open();
            }
          }}
          className="inline-flex cursor-pointer"
        >
          {trigger}
        </span>
      ) : (
        <Button
          variant={initial ? "ghost" : "primary"}
          size="sm"
          onPress={open}
          className={initial ? "" : "rounded-xl font-semibold shadow-xs"}
        >
          {triggerLabel ?? (initial ? t.task.edit : t.task.new)}
        </Button>
      )}

      <GlassModal
        isOpen={isOpen}
        onClose={() => {
          if (!pending) setIsOpen(false);
        }}
        maxWidth="xl"
        title={initial ? t.task.editTitle : t.task.newTitle}
        subtitle={initial ? initial.title : (lists.find((l) => l.id === listId)?.name ?? t.task.newSubtitle)}
        icon={<CalendarClock size={20} />}
        footer={
          <button
            type="submit"
            form="task-form"
            disabled={pending || !remsLoaded}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-accent px-6 text-sm font-semibold text-accent-foreground shadow-xs transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
          >
            {pending && <Spinner size="sm" color="current" />}
            {initial ? t.task.update : t.task.create}
          </button>
        }
      >
        <form
          key={draftId}
          id="task-form"
          onChange={(event) => {
            if (
              !(event.target instanceof HTMLInputElement) ||
              !/^(due|scheduled)_(date|time)$/.test(event.target.name)
            )
              return;
            const data = new FormData(event.currentTarget);
            setWarning(
              afterDeadline({
                scheduled_date: String(data.get("scheduled_date")),
                scheduled_time: String(data.get("scheduled_time")),
                due_date: String(data.get("due_date")),
                due_time: String(data.get("due_time")),
              }),
            );
          }}
          onSubmit={(event) => {
            event.preventDefault();
            handle(new FormData(event.currentTarget));
          }}
          className="flex flex-col gap-4 pb-1"
        >
          <TextField fullWidth isRequired name="title" defaultValue={snapshot?.title ?? ""}>
            <Label className="text-xs font-semibold">{t.task.title}</Label>
            <Input placeholder={t.task.titlePh} spellCheck={false} className="mt-1 rounded-xl glass-input" />
          </TextField>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="task-desc" className="text-xs font-semibold">
              {t.task.description}
            </label>
            <textarea
              id="task-desc"
              name="description"
              rows={3}
              defaultValue={snapshot?.description ?? ""}
              placeholder={t.task.descPh}
              spellCheck={false}
              className="mt-1 w-full rounded-xl glass-input px-3 py-2 text-sm text-foreground placeholder:text-muted outline-none resize-y"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">
              {t.task.checklistTitle}
              {items.length > 0 && (
                <span className="ml-1.5 font-normal text-muted tabular-nums">
                  ({items.filter((it) => it.done).length}/{items.length})
                </span>
              )}
            </span>
            {items.length > 0 && (
              <div className="flex flex-col gap-1.5">
                {items.map((it) => (
                  <div key={it.id} className="flex items-center gap-2">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={it.done}
                      aria-label={it.text || t.task.checklistTitle}
                      onClick={() =>
                        setItems((prev) => prev.map((p) => (p.id === it.id ? { ...p, done: !p.done } : p)))
                      }
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-all cursor-pointer ${
                        it.done ? "border-accent bg-accent text-accent-foreground" : "border-muted"
                      }`}
                    >
                      {it.done && <Check size={13} strokeWidth={3} />}
                    </button>
                    <input
                      type="text"
                      value={it.text}
                      maxLength={120}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((p) => (p.id === it.id ? { ...p, text: e.target.value } : p)),
                        )
                      }
                      placeholder={t.task.itemPh}
                      spellCheck={false}
                      className="min-w-0 flex-1 rounded-lg glass-input px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted outline-none"
                    />
                    <button
                      type="button"
                      aria-label={t.del.confirm}
                      onClick={() => setItems((prev) => prev.filter((p) => p.id !== it.id))}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted hover:text-danger transition-colors cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {items.length < 30 && (
              <button
                type="button"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    { id: `cl_${Date.now()}_${prev.length}`, text: "", done: false },
                  ])
                }
                className="self-start rounded-xl glass-btn px-3 py-1.5 text-xs font-medium text-muted hover:text-foreground transition-colors cursor-pointer"
              >
                <Plus size={13} className="mr-1 inline" />
                {t.task.addItem}
              </button>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">
              {t.task.remindersTitle}
              {rems.length > 0 && (
                <span className="ml-1.5 font-normal text-muted tabular-nums">({rems.length})</span>
              )}
            </span>
            {rems.length > 0 && (
              <div className="flex flex-col gap-1.5">
                {rems.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={t.task.remindersTitle}
                      value={r.anchor}
                      disabled={r.sent}
                      className="rounded-lg glass-input p-2 text-sm"
                      onChange={(e) =>
                        setRems((prev) =>
                          prev.map((p) => (p.id === r.id ? { ...p, anchor: e.target.value } : p)),
                        )
                      }
                    >
                      <option value="absolute">{t.task.fixedReminder}</option>
                      <option value="schedule">{t.task.scheduledDate}</option>
                      <option value="deadline">{t.task.dueDate}</option>
                    </select>
                    {r.anchor !== "absolute" && !r.sent ? (
                      <label className="text-xs">
                        <input
                          type="number"
                          className="glass-input rounded-lg p-2 w-20"
                          min="0"
                          max="525600"
                          required
                          value={r.minutes}
                          onChange={(e) =>
                            setRems((prev) =>
                              prev.map((p) =>
                                p.id === r.id ? { ...p, minutes: Number(e.target.value) } : p,
                              ),
                            )
                          }
                        />{" "}
                        {t.task.minutesBefore} ·{" "}
                        {r.anchor === "schedule" ? t.task.planDefault : t.task.dueDefault}
                      </label>
                    ) : (
                      <input
                        type="datetime-local"
                        value={r.at}
                        disabled={r.sent}
                        onChange={(e) =>
                          setRems((prev) =>
                            prev.map((p) => (p.id === r.id ? { ...p, at: e.target.value } : p)),
                          )
                        }
                        className="min-w-0 flex-1 rounded-lg glass-input px-2.5 py-1.5 text-sm text-foreground outline-none tabular-nums disabled:opacity-60"
                      />
                    )}
                    <button
                      type="button"
                      aria-label={t.del.confirm}
                      onClick={() => {
                        setRems((prev) => prev.filter((p) => p.id !== r.id));
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted hover:text-danger transition-colors cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {failed ? (
              <button
                type="button"
                onClick={() => {
                  setFailed(false);
                  setAttempt((a) => a + 1);
                }}
              >
                {t.validation.retryLoad} ↻
              </button>
            ) : !remsLoaded ? (
              <Spinner size="sm" />
            ) : null}
            {remsLoaded && rems.length < 10 && (
              <button
                type="button"
                onClick={() => {
                  const d = new Date(Date.now() + 3600000);
                  const y = d.getFullYear();
                  const m = String(d.getMonth() + 1).padStart(2, "0");
                  const day = String(d.getDate()).padStart(2, "0");
                  const h = String(d.getHours()).padStart(2, "0");
                  const min = String(d.getMinutes()).padStart(2, "0");
                  setRems((prev) => [
                    ...prev,
                    {
                      id: `nr_${Date.now()}_${prev.length}`,
                      anchor: "absolute",
                      minutes: 15,
                      at: `${y}-${m}-${day}T${h}:${min}`,
                    },
                  ]);
                }}
                className="self-start rounded-xl glass-btn px-3 py-1.5 text-xs font-medium text-muted hover:text-foreground transition-colors cursor-pointer"
              >
                <Plus size={13} className="mr-1 inline" />
                {t.task.addReminder}
              </button>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <SearchableSelect
              label={t.task.list}
              placeholder={t.task.noList}
              emptyLabel={t.task.noList}
              searchPlaceholder={t.task.searchList}
              options={listOptions}
              value={listId}
              onChange={setListId}
              allowClear={true}
            />
          </div>

          {snapshot?.schedule_source === "blocks" && (
            <label className="text-sm">
              {t.task.scheduledDate}
              <select name="move_blocks" className="glass-input rounded-xl p-2 w-full">
                <option value="one">{t.planning.one}</option>
                <option value="all">{t.planning.all}</option>
              </select>
            </label>
          )}
          {warning && (
            <p role="status" className="text-sm text-danger">
              {t.task.afterDeadline}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="plan-date" className="text-xs font-semibold">
                {t.task.scheduledDate}
              </label>
              <input
                id="plan-date"
                type="date"
                name="scheduled_date"
                defaultValue={snapshot?.scheduled_date ?? defaultScheduledDate ?? ""}
                className="mt-1 w-full rounded-xl glass-input px-3 py-2 text-sm text-foreground outline-none"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="plan-time" className="text-xs font-semibold">
                {t.task.scheduledTime}
              </label>
              <input
                id="plan-time"
                type="time"
                name="scheduled_time"
                defaultValue={snapshot?.scheduled_time ?? ""}
                className="mt-1 w-full rounded-xl glass-input px-3 py-2 text-sm text-foreground outline-none"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="task-date" className="text-xs font-semibold">
                {t.task.dueDate}
              </label>
              <input
                id="task-date"
                type="date"
                name="due_date"
                defaultValue={snapshot?.due_date ?? ""}
                className="mt-1 w-full rounded-xl glass-input px-3 py-2 text-sm text-foreground outline-none"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="task-time" className="text-xs font-semibold">
                {t.task.time}
              </label>
              <input
                id="task-time"
                type="time"
                name="due_time"
                defaultValue={snapshot?.due_time ?? ""}
                className="mt-1 w-full rounded-xl glass-input px-3 py-2 text-sm text-foreground outline-none"
              />
            </div>
            <div className="flex flex-col gap-1.5 col-span-2 sm:col-span-1">
              <label htmlFor="task-est" className="text-xs font-semibold whitespace-nowrap">
                {t.task.estimatedShort}
              </label>
              <input
                id="task-est"
                type="number"
                name="estimated_hours"
                min={0}
                max={999}
                step={0.5}
                inputMode="decimal"
                defaultValue={snapshot?.estimated_hours ?? ""}
                placeholder="0"
                className="mt-1 w-full rounded-xl glass-input px-3 py-2 text-sm text-foreground outline-none tabular-nums"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">{t.task.priority}</span>
            <div className="grid grid-cols-4 gap-1.5" role="group" aria-label={t.task.priority}>
              {PRIORITY_VALUES.map((p) => {
                const sel = priority === p;
                const color = priorityColor(p);
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={sel}
                    aria-label={t.priorities[p]}
                    onClick={() => setPriority(p)}
                    className={`flex h-10 items-center justify-center gap-1 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                      sel
                        ? "border border-current ring-1 shadow-xs"
                        : "glass-btn text-muted hover:text-foreground"
                    }`}
                    style={sel ? { color, borderColor: color, backgroundColor: color + "22" } : undefined}
                  >
                    <Flag size={13} style={{ color: sel ? color : undefined }} />P{p}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">{t.task.matrix}</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={urgent}
                onClick={() => setUrgent((v) => !v)}
                className={`rounded-2xl p-3 text-left transition-all cursor-pointer ${
                  urgent
                    ? "border border-red-500/60 bg-red-500/15 ring-1 ring-red-500/30 shadow-xs"
                    : "glass-btn"
                }`}
              >
                <span
                  className={`block text-sm font-semibold ${urgent ? "text-red-500" : "text-foreground"}`}
                >
                  {t.task.urgentQ}
                </span>
                <span className="block text-xs text-muted mt-0.5">{t.task.urgentHint}</span>
              </button>
              <button
                type="button"
                aria-pressed={important}
                onClick={() => setImportant((v) => !v)}
                className={`rounded-2xl p-3 text-left transition-all cursor-pointer ${
                  important
                    ? "border border-accent bg-accent/20 ring-1 ring-accent/30 shadow-xs"
                    : "glass-btn"
                }`}
              >
                <span
                  className={`block text-sm font-semibold ${important ? "text-accent" : "text-foreground"}`}
                >
                  {t.task.importantQ}
                </span>
                <span className="block text-xs text-muted mt-0.5">{t.task.importantHint}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <SearchableSelect
              label={t.task.previous}
              placeholder={t.task.nonePrev}
              emptyLabel={t.task.nonePrev}
              searchPlaceholder={t.task.searchPrevTask}
              options={previousTaskOptions}
              taskMode="pending"
              exclude={downstreamIds}
              value={previousTaskId}
              onChange={(v) => {
                setPreviousChanged(true);
                setPreviousTaskId(v);
              }}
              allowClear={true}
            />
          </div>

          {conflict && (
            <section role="alert" className="rounded-xl border border-border p-3 text-sm">
              <p>
                {t.task.savedVersion} · {conflict.title}
              </p>
              <p className="text-muted">{t.task.conflictHelp}</p>
              <div className="mt-2 flex gap-3">
                <button
                  type="button"
                  className="rounded-xl border border-border p-2"
                  onClick={() => {
                    resetDraft(conflict);
                    setAttempt((n) => n + 1);
                  }}
                >
                  {t.task.reloadTask}
                </button>
                <button
                  type="button"
                  className="rounded-xl border border-border p-2"
                  onClick={() => {
                    setVersion(conflict.updated_at);
                    setConflict(null);
                    setError(undefined);
                  }}
                >
                  {t.task.reapply}
                </button>
              </div>
            </section>
          )}
          {error && !conflict && (
            <p aria-live="polite" className="text-xs text-danger">
              {taskSaveError(error, t)}
            </p>
          )}
        </form>
      </GlassModal>
    </>
  );
}

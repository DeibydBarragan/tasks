import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { rememberPushLanguage } from "@/features/notifications/language";
import { taskSaveError } from "@/features/tasks/save-error";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { dbFailure } from "@/lib/action-result";

afterEach(() => { vi.unstubAllGlobals(); });

it("distinguishes offline, access and missing tasks in both languages", () => {
  expect(dbFailure({ code: "42501", message: "internal" }).error).toBe("forbidden");
  for (const t of Object.values(dictionaries)) {
    const messages = ["offline", "network", "auth", "forbidden", "notFound", "conflict", "unknown"]
      .map((code) => taskSaveError(code, t));
    expect(new Set(messages).size).toBe(messages.length);
    expect(messages.every(Boolean)).toBe(true);
  }
});

it("uses the last device language for reminders and summaries and falls back without storage", async () => {
  const entries = new Map<string, Response>();
  const cache = {
    open: async () => ({ put: (key: string, value: Response) => entries.set(key, value) }),
    match: async (key: string) => entries.get(key)?.clone(),
  };
  vi.stubGlobal("caches", cache);
  const showNotification = vi.fn();
  let push!: (event: object) => void;
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    caches: cache,
    self: {
      registration: { showNotification },
      addEventListener(name: string, handler: typeof push) {
        if (name === "push") push = handler;
      },
    },
  });
  async function send(payload: object) {
    let done!: Promise<void>;
    push({ data: { json: () => ({ ...payload }) }, waitUntil: (p: Promise<void>) => { done = p; } });
    await done;
    return showNotification.mock.lastCall;
  }
  await rememberPushLanguage("en");
  expect(await send({ kind: "reminder", body: "Dentista" })).toEqual(["Reminder", expect.objectContaining({ body: "Dentista" })]);
  expect(await send({ kind: "overdue", count: 1 })).toEqual(["Overdue tasks", expect.objectContaining({ body: "1 pending task" })]);
  await rememberPushLanguage("es");
  expect(await send({ kind: "overdue", count: 3 })).toEqual(["Tareas vencidas", expect.objectContaining({ body: "3 tareas pendientes" })]);
  expect(entries.size).toBe(1);
  entries.clear();
  expect(await send({ title: "Recordatorio", body: "Cita" })).toEqual(["Recordatorio", expect.objectContaining({ body: "Cita" })]);
});

it("explains invalid task fields without exposing backend messages", () => {
  for (const t of Object.values(dictionaries)) {
    expect(taskSaveError("invalid.estimated_hours", t)).toBe(t.validation.estimated_hours);
    expect(taskSaveError("invalid.title", t)).toContain("120");
    expect(taskSaveError("invalid.unknown", t)).toBe(t.task.saveFail);
  }
});

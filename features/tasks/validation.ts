import { z } from "zod";

const taskSchema = z
  .object({
    title: z.string().trim().min(1, "needTitle").max(120),
    description: z.string().trim().max(2000).nullable(),
    list_id: z.string().uuid().nullable().or(z.literal("")),
    due_date: z.string().date().nullable().or(z.literal("")),
    due_time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .nullable()
      .or(z.literal("")),
    scheduled_date: z.string().date().nullable().or(z.literal("")),
    scheduled_time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .nullable()
      .or(z.literal("")),
    priority: z.coerce.number().int().min(1).max(4),
    is_urgent: z.boolean(),
    is_important: z.boolean(),
    next_task_id: z.string().uuid().nullable().or(z.literal("")).optional(),
    previous_task_id: z.string().uuid().nullable().or(z.literal("")).optional(),
    estimated_hours: z.number().min(0).max(999).nullable(),
    reminders: z
      .array(
        z.object({
          id: z.string().uuid().nullable(),
          at: z.string().datetime({ offset: true }).nullable(),
          anchor: z.enum(["absolute", "schedule", "deadline"]).default("absolute"),
          minutes_before: z.number().int().min(0).max(525600).nullish(),
        }),
      )
      .max(10)
      .optional(),
    checklist: z
      .array(
        z.object({
          id: z.string().min(1).max(40),
          text: z.string().trim().min(1).max(120),
          done: z.boolean(),
        }),
      )
      .max(30)
      .optional(),
  })
  .refine(
    (t) =>
      t.reminders?.every((r) =>
        r.anchor === "absolute"
          ? !!r.at && r.minutes_before == null
          : r.minutes_before != null && !!(r.anchor === "schedule" ? t.scheduled_date : t.due_date),
      ) ?? true,
    { path: ["reminders"] },
  )
  .refine((t) => !t.due_time || !!t.due_date, { path: ["due_date"] })
  .refine((t) => !t.scheduled_time || !!t.scheduled_date, { path: ["scheduled_date"] });

export function normEmpty(v: string | null | undefined | ""): string | null {
  if (!v) return null;
  const t = v.trim();
  return t ? t : null;
}

function json(fd: FormData, key: string) {
  if (!fd.has(key)) return undefined;
  try {
    return JSON.parse(String(fd.get(key)));
  } catch {
    return null;
  }
}
export function parseTaskInput(formData: FormData) {
  const hoursRaw = String(formData.get("estimated_hours") ?? "").trim();
  const hoursNum = hoursRaw === "" ? null : Math.round(Number(hoursRaw) * 10) / 10;
  return taskSchema.safeParse({
    title: String(formData.get("title") ?? ""),
    description: normEmpty(String(formData.get("description") ?? "")),
    list_id: String(formData.get("list_id") ?? ""),
    scheduled_date: String(formData.get("scheduled_date") ?? ""),
    scheduled_time: String(formData.get("scheduled_time") ?? ""),
    due_date: String(formData.get("due_date") ?? ""),
    due_time: String(formData.get("due_time") ?? ""),
    priority: Number(formData.get("priority") ?? 4),
    is_urgent: formData.get("is_urgent") === "1" || formData.get("is_urgent") === "on",
    is_important: formData.get("is_important") === "1" || formData.get("is_important") === "on",
    next_task_id: String(formData.get("next_task_id") ?? ""),
    previous_task_id: String(formData.get("previous_task_id") ?? ""),
    estimated_hours: hoursNum,
    reminders: json(formData, "reminders"),
    checklist: json(formData, "checklist"),
  });
}

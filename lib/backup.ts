import { z } from "zod";
const id = z.uuid();
const reference = id.nullable();
const instant = z.iso.datetime({ offset: true });
const task = z
  .object({
    id,
    title: z.string().trim().min(1).max(120),
    list_id: reference,
    next_task_id: reference,
    checklist: z.array(z.object({ id: z.string(), text: z.string(), done: z.boolean() })).max(30),
    status: z.enum(["pending", "completed"]),
    priority: z.number().int().min(1).max(4),
  })
  .passthrough();
const shape = z
  .object({
    backup_id: id.optional(),
    app: z.literal("tasks"),
    version: z.union([z.literal(1), z.literal(2)]),
    exportedAt: z.iso.datetime({ offset: true }),
    counts: z.record(z.string(), z.number().int().nonnegative()),
    tasks: z.array(task),
    blocks: z
      .array(
        z
          .object({
            id,
            task_id: reference,
            kind: z.enum(["work", "break"]),
            starts_at: instant,
            ends_at: instant,
            zone: z.string().min(1),
          })
          .passthrough()
          .refine(
            (b) => Date.parse(b.ends_at) > Date.parse(b.starts_at) && (b.kind === "work" || !b.task_id),
          ),
      )
      .optional(),
    capacity: z
      .array(z.object({ day: z.iso.date(), minutes: z.number().int().min(0).max(1440) }).passthrough())
      .optional(),
    lists: z.array(z.object({ id, name: z.string().min(1) }).passthrough()),
    sessions: z.array(
      z
        .object({
          id,
          task_id: reference,
          list_id: reference,
          started_at: instant,
          ended_at: instant.nullable(),
          duration_seconds: z.number().int().nullable(),
        })
        .passthrough(),
    ),
    reminders: z.array(
      z
        .object({ id, task_id: id, remind_at: z.iso.datetime({ offset: true }), sent: z.boolean() })
        .passthrough(),
    ),
    events: z
      .array(
        z
          .object({
            id,
            task_id: reference,
            kind: z.enum(["created", "completed", "reopened", "postponed", "deleted", "restored"]),
            occurred_at: instant,
            local_day: z.iso.date(),
            zone: z.string().min(1),
          })
          .passthrough(),
      )
      .optional(),
    chains: z.array(z.object({ id }).passthrough()).optional(),
    members: z
      .array(z.object({ task_id: id, chain_id: id, position: z.number().int().positive() }))
      .optional(),
  })
  .passthrough();
export const maxBackupSize = 32 * 1024 * 1024;
export function readBackup(value: unknown) {
  const data = shape.parse(value);
  const keys = [
    "tasks",
    "lists",
    "sessions",
    "reminders",
    ...(data.version === 2 ? ["events", "chains", "members"] : []),
  ];
  for (const key of keys) {
    const rows = data[key] as { id: string }[];
    if (
      !Array.isArray(rows) ||
      rows.length !== data.counts[key] ||
      (key !== "members" && new Set(rows.map((x) => x.id)).size !== rows.length)
    )
      throw Error("invalid");
  }
  if (
    data.blocks &&
    (data.blocks.length !== data.counts.blocks ||
      new Set(data.blocks.map((b) => b.id)).size !== data.blocks.length)
  )
    throw Error("blocks");
  if (
    data.capacity &&
    (data.capacity.length !== data.counts.capacity ||
      new Set(data.capacity.map((c) => c.day)).size !== data.capacity.length)
  )
    throw Error("capacity");
  const tasks = new Map(data.tasks.map((t) => [t.id, t.next_task_id]));
  const lists = new Set(data.lists.map((l) => l.id));
  const seen = new Set<string>(),
    prev = new Set<string>();
  for (const t of data.tasks) {
    if (t.list_id && !lists.has(t.list_id)) throw Error("list");
    if (t.next_task_id) {
      if (prev.has(t.next_task_id) || !tasks.has(t.next_task_id)) throw Error("link");
      prev.add(t.next_task_id);
    }
    const path = new Set<string>();
    for (let k: string | null = t.id; k && !seen.has(k); k = tasks.get(k) ?? null) {
      if (path.has(k)) throw Error("cycle");
      path.add(k);
    }
    for (const k of path) seen.add(k);
  }
  for (const r of [...data.sessions, ...data.reminders, ...(data.blocks ?? []), ...(data.events ?? [])])
    if (r.task_id && !tasks.has(r.task_id)) throw Error("task");
  for (const s of data.sessions) if (s.list_id && !lists.has(s.list_id)) throw Error("list");
  if (data.version === 2) {
    const chains = new Map(data.chains?.map((c) => [c.id, [] as string[]]));
    const members = new Set<string>();
    for (const m of data.members ?? []) {
      if (!chains.has(m.chain_id) || !tasks.has(m.task_id) || members.has(m.task_id)) throw Error("member");
      members.add(m.task_id);
      const ordered = chains.get(m.chain_id)!;
      if (m.position > tasks.size || ordered[m.position - 1]) throw Error("position");
      ordered[m.position - 1] = m.task_id;
    }
    for (const ordered of chains.values()) {
      if (ordered.length < 2 || prev.has(ordered[0])) throw Error("head");
      for (let i = 0; i < ordered.length; i++)
        if (tasks.get(ordered[i]) !== (ordered[i + 1] ?? null)) throw Error("order");
    }
    if (members.size !== prev.size + chains.size) throw Error("missing chain");
  }
  return data;
}

import { Temporal } from "@js-temporal/polyfill";
import { addDaysISO } from "./dates";
import { midnight, minutesInDay } from "./time";

export type Block = {
  id: string;
  version: number;
  task_id: string | null;
  kind: "work" | "break";
  starts_at: string;
  ends_at: string;
  zone: string;
  title: string | null;
  estimated_hours: number | null;
};
export type Planning = {
  zone: string;
  availability: number[];
  weekStart: number;
  exceptions: Record<string, number>;
  blocks: Block[];
  planned: { id: string; scheduled_date: string; estimated_hours: number | null; allocated: number | null }[];
};
export type Slice = { block: Block; start: number; end: number; overlap: boolean };
export function weekOf(date: string, first = 1) {
  const d = Temporal.PlainDate.from(date);
  return d.subtract({ days: (d.dayOfWeek - first + 7) % 7 }).toString();
}
export function clock(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, "0")).join(":");
}
export function capacityStatus(
  minutes: number,
  limit: number,
): "outside" | "rest" | "high" | "available" | "excess" {
  if (!limit) return minutes ? "outside" : "rest";
  return minutes > limit ? "excess" : minutes >= limit * 0.8 ? "high" : "available";
}
export function loadDay(data: Planning, day: string) {
  const start = midnight(day, data.zone),
    end = midnight(addDaysISO(day, 1), data.zone);
  const limit = data.exceptions[day] ?? data.availability[Temporal.PlainDate.from(day).dayOfWeek % 7];
  let minutes = 0,
    unallocated = 0,
    unknown = 0;
  const parts: Slice[] = [];
  for (const block of data.blocks) {
    const a = Math.max(start, Date.parse(block.starts_at)),
      b = Math.min(end, Date.parse(block.ends_at));
    if (a >= b) continue;
    if (block.kind === "work") minutes += (b - a) / 60000;
    parts.push({
      block,
      start: a === start ? 0 : minutesInDay(a, data.zone),
      end: b === end ? 1440 : minutesInDay(b, data.zone),
      overlap: false,
    });
  }
  parts.sort((a, b) => Date.parse(a.block.starts_at) - Date.parse(b.block.starts_at));
  let last: Slice | undefined;
  for (const p of parts) {
    if (last && Date.parse(last.block.ends_at) > Date.parse(p.block.starts_at))
      p.overlap = last.overlap = true;
    if (!last || Date.parse(p.block.ends_at) > Date.parse(last.block.ends_at)) last = p;
  }
  for (const t of data.planned) {
    if (t.scheduled_date !== day) continue;
    const estimated = (t.estimated_hours ?? 0) * 60;
    if (!estimated) unknown++;
    if (t.allocated == null) minutes += estimated;
    unallocated += Math.max(0, estimated - (t.allocated ?? 0));
  }
  return {
    day,
    limit,
    minutes,
    parts,
    unknown,
    unallocated,
    overlap: parts.some((p) => p.overlap),
    status: capacityStatus(minutes, limit),
  };
}
export type DayLoad = ReturnType<typeof loadDay>;

import { Temporal } from "@js-temporal/polyfill";

export function validZone(zone?: string | null) {
  if (!zone) return "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return zone;
  } catch {
    return "UTC";
  }
}
export function localDate(zone: string, now = Date.now()) {
  return Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone).toPlainDate().toString();
}
export function monday(date: string) {
  const d = Temporal.PlainDate.from(date);
  return d.subtract({ days: d.dayOfWeek - 1 }).toString();
}
export function midnight(date: string, zone: string) {
  return Temporal.PlainDate.from(date).toZonedDateTime(zone).epochMilliseconds;
}
export function localTime(date: string, time: string, zone: string) {
  return Temporal.PlainDateTime.from(date + "T" + time).toZonedDateTime(zone, { disambiguation: "reject" })
    .epochMilliseconds;
}
export function dayOffset(start: string, end: string) {
  return Temporal.PlainDate.from(start).until(Temporal.PlainDate.from(end)).days;
}
export function minutesInDay(instant: number, zone: string) {
  const time = Temporal.Instant.fromEpochMilliseconds(instant).toZonedDateTimeISO(zone);
  return time.hour * 60 + time.minute;
}
export function weekLabel(date: string, lang: string) {
  const first = Temporal.PlainDate.from(date);
  return new Intl.DateTimeFormat(lang, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).formatRange(new Date(first.toString()), new Date(first.add({ days: 6 }).toString()));
}

type Row = { started_at: string; ended_at: string | null; duration_seconds: number | null };
export function focusParts<T extends Row>(
  rows: T[],
  from: number,
  to: number,
  zone: string,
  now = Date.now(),
) {
  const output: (T & { local_day: string; provisional: boolean })[] = [];
  for (const row of rows) {
    const original = Date.parse(row.started_at);
    const end = Math.min(to, row.ended_at ? Date.parse(row.ended_at) : now);
    let cursor = Math.max(original, from);
    while (cursor < end) {
      const day = localDate(zone, cursor);
      const next = midnight(Temporal.PlainDate.from(day).add({ days: 1 }).toString(), zone);
      const cut = Math.min(next, end);
      // Cumulative whole seconds keep the sum across midnight equal to the session duration.
      const seconds = Math.floor((cut - original) / 1000) - Math.floor((cursor - original) / 1000);
      output.push({
        ...row,
        local_day: day,
        started_at: new Date(cursor).toISOString(),
        ended_at: new Date(cut).toISOString(),
        duration_seconds: seconds,
        provisional: !row.ended_at,
      });
      cursor = cut;
    }
  }
  return output;
}

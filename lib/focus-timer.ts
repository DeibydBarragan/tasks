import { Temporal } from "@js-temporal/polyfill";
import type { FocusSession } from "./types";
export type Segment = { kind: "work" | "pause" | "break" | "ready"; start: string; end: string | null };
export type Mode = "clock" | "25/5" | "50/10" | "countdown" | "estimate";
export function workSeconds(session: FocusSession, now = Date.now()) {
  if (session.ended_at && session.duration_seconds != null) return session.duration_seconds;
  const parts = session.segments ?? [{ kind: "work", start: session.started_at, end: session.ended_at }];
  return parts.reduce((total, part) => {
    if (part.kind !== "work") return total;
    if (part.end)
      return (
        total +
        Math.floor(Temporal.Instant.from(part.start).until(Temporal.Instant.from(part.end)).total("seconds"))
      );
    const end = Math.min(now, session.phase_ends ? Date.parse(session.phase_ends) : Infinity);
    return total + Math.max(0, Math.floor((end - Date.parse(part.start)) / 1000));
  }, 0);
}
export function displaySeconds(session: FocusSession, now = Date.now()) {
  if (session.phase_ends) return Math.max(0, Math.ceil((Date.parse(session.phase_ends) - now) / 1000));
  if (session.remaining_seconds != null) return session.remaining_seconds;
  if (session.segments?.at(-1)?.kind === "ready") return 0;
  return workSeconds(session, now);
}

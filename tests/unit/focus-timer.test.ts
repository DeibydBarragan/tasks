import { expect, it } from "vitest";
import { displaySeconds, workSeconds } from "@/lib/focus-timer";
import { focusParts } from "@/lib/time";
import type { FocusSession } from "@/lib/types";
const at = (s: number) => new Date(s * 1000).toISOString();
it("clips sleeping clients at the deadline and freezes paused countdowns", () => {
  const row = {
    started_at: at(0),
    ended_at: null,
    phase_ends: at(1500),
    duration_seconds: null,
    segments: [{ kind: "work", start: at(0), end: null }],
  } as FocusSession;
  expect(displaySeconds(row, 900000)).toBe(600);
  expect(workSeconds(row, 1800000)).toBe(1500);
  expect(focusParts([row], 0, 2000000, "UTC", 1800000)[0].duration_seconds).toBe(1500);
  expect(displaySeconds({ ...row, phase_ends: null, remaining_seconds: 345 }, 3600000)).toBe(345);
});
it("counts two hours of work around a ten-minute pause", () => {
  const row = {
    started_at: at(0),
    ended_at: at(7800),
    duration_seconds: 7200,
    segments: [
      { kind: "work", start: at(0), end: at(3600) },
      { kind: "pause", start: at(3600), end: at(4200) },
      { kind: "work", start: at(4200), end: at(7800) },
    ],
  } as FocusSession;
  expect(workSeconds(row)).toBe(7200);
  expect(focusParts([row], 0, 8000000, "UTC").map((s) => s.duration_seconds)).toEqual([3600, 3600]);
});

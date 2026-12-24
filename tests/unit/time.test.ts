import { expect, it } from "vitest";
import { focusParts, midnight, monday, weekLabel, localDate, localTime, dayOffset } from "@/lib/time";
const zone = "America/Bogota";
it("splits Sunday through Monday and keeps a crossing session in both queries", () => {
  const rows = [
    { started_at: "2026-06-01T04:00:00Z", ended_at: "2026-06-01T06:00:00Z", duration_seconds: 7200 },
  ];
  const start = midnight("2026-06-01", zone);
  expect(monday("2026-06-03")).toBe("2026-06-01");
  expect(focusParts(rows, start - 86400000, start + 86400000, zone).map((p) => p.duration_seconds)).toEqual([
    3600, 3600,
  ]);
  expect(focusParts(rows, start, start + 86400000, zone)[0].duration_seconds).toBe(3600);
  expect(localDate(zone, start - 1)).toBe("2026-05-31");
  expect(weekLabel("2026-05-25", "es")).toContain("31");
});
it.each([
  ["2026-03-08", "2026-03-09", 23],
  ["2026-11-01", "2026-11-02", 25],
] as const)("uses calendar boundaries on %s", (a, b, h) => {
  const zone = "America/New_York";
  expect(dayOffset(a, b)).toBe(1);
  expect(midnight(b, zone) - midnight(a, zone)).toBe(h * 3600000);
});
it("rejects nonexistent times and clips live sessions to a single snapshot", () => {
  expect(() => localTime("2026-03-08", "02:30", "America/New_York")).toThrow();
  const now = Date.parse("2024-03-01T05:05:00Z");
  const [first, last] = focusParts(
    [{ started_at: "2024-03-01T04:55:00Z", ended_at: null, duration_seconds: null }],
    0,
    now + 5000,
    zone,
    now,
  );
  expect(first.local_day).toBe("2024-02-29");
  expect(last).toMatchObject({ duration_seconds: 300, provisional: true });
});

it("assigns both evening completions to the same Bogotá day across New Year", () => {
  const days = ["2025-12-31T22:00:00Z", "2026-01-01T02:30:00Z"].map((t) => localDate(zone, Date.parse(t)));
  expect([...new Set(days)]).toEqual(["2025-12-31"]);
});
it("includes Monday at 00:05 and excludes the following Monday at midnight", () => {
  const from = midnight(monday("2026-06-05"), zone);
  const to = midnight("2026-06-08", zone);
  const sessions = [from + 300000, to].map((start) => ({
    started_at: new Date(start).toISOString(),
    ended_at: new Date(start + 60000).toISOString(),
    duration_seconds: 60,
  }));
  expect(focusParts(sessions, from, to, zone)).toMatchObject([{ local_day: "2026-06-01", duration_seconds: 60 }]);
});

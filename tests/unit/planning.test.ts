import { it, expect } from "vitest";
import { capacityStatus, loadDay, weekOf, type Planning, type Block } from "@/lib/planning";
const day = "2035-04-02";
const item: Block = {
  id: "a",
  version: 1,
  kind: "work",
  task_id: "t",
  starts_at: day + "T23:30Z",
  ends_at: "2035-04-03T00:30Z",
  zone: "UTC",
  title: "A",
  estimated_hours: 3,
};
const data: Planning = {
  zone: "UTC",
  availability: Array(7).fill(480),
  weekStart: 1,
  exceptions: {},
  blocks: [item],
  planned: [{ id: "t", scheduled_date: day, estimated_hours: 3, allocated: 60 }],
};
it("splits at midnight and never adds the same estimate twice", () => {
  expect(loadDay(data, day)).toMatchObject({ minutes: 30, unallocated: 120, unknown: 0, overlap: false });
  expect(loadDay(data, "2035-04-03")).toMatchObject({ minutes: 30, unallocated: 0 });
  expect(loadDay({ ...data, zone: "America/Bogota" }, day).minutes).toBe(60);
  expect(
    loadDay({ ...data, blocks: [item, { ...item, id: "other", kind: "break", task_id: null }] }, day),
  ).toMatchObject({ minutes: 30, overlap: true });
});
it("counts estimates without blocks and unknown tasks separately", () => {
  expect(
    loadDay(
      {
        ...data,
        blocks: [],
        planned: [
          { ...data.planned[0], allocated: null },
          { id: "b", scheduled_date: day, estimated_hours: null, allocated: null },
        ],
        exceptions: { [day]: 0 },
      },
      day,
    ),
  ).toMatchObject({ minutes: 180, unknown: 1, limit: 0, status: "outside" });
});
it("uses elapsed time on a 23-hour date", () => {
  expect(
    loadDay(
      {
        ...data,
        zone: "America/New_York",
        blocks: [{ ...item, starts_at: "2026-03-08T05:00Z", ends_at: "2026-03-09T04:00Z" }],
      },
      "2026-03-08",
    ).minutes,
  ).toBe(1380);
});
it("uses the chosen start of week and inclusive thresholds", () => {
  expect(weekOf(day, 0)).toBe("2035-04-01");
  expect(weekOf(day, 1)).toBe(day);
  expect([4, 6.4, 7, 8, 10].map((h) => capacityStatus(h * 60, 480))).toEqual([
    "available",
    "high",
    "high",
    "high",
    "excess",
  ]);
  expect(capacityStatus(0, 0)).toBe("rest");
});

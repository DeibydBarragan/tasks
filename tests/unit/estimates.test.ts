import { expect, it } from "vitest";
import { variance, summarizeTime } from "@/features/focus/estimates";
it("compares lifetime seconds only with positive estimates", () => {
  expect(variance(2, 9000)).toMatchObject({ difference: 1800, percent: 25 });
  expect(variance(3, 8100)).toMatchObject({ difference: -2700, percent: -25 });
  expect(variance(null, 7200)).toBeNull();
  expect(variance(0, 7200)).toBeNull();
});
it("counts split sessions once, keeping free time and live time separate", () => {
  const row = {
    task_id: "a",
    tasks: { title: "Example", estimated_hours: 2 },
    lifetime_seconds: 9000,
    duration_seconds: 900,
  };
  expect(summarizeTime([row, row, { ...row, task_id: null }, { ...row, provisional: true }])).toMatchObject({
    tasks: [{ period: 1800, total: 9000, delta: { percent: 25 } }],
    free: 900,
    provisional: 900,
  });
});

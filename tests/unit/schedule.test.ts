import { it, expect } from "vitest";
import { todaySection, taskDays, afterDeadline } from "@/lib/schedule";
import { parseTaskInput } from "@/features/tasks/validation";

const today = "2035-04-02";
const row = { scheduled_date: today, due_date: today, due_time: null, status: "pending" as const };

it("shows one milestone per day and keeps pending deadlines through the local day", () => {
  expect(taskDays(row)).toEqual([today]);
  expect(todaySection(row, today, "23:59")).toBe("today");
  expect(todaySection({ ...row, due_time: "12:00" }, today, "12:01")).toBe("overdue");
  expect(todaySection({ ...row, status: "completed", due_time: "12:00" }, today, "12:01")).toBe("today");
  expect(todaySection(row, "2035-04-03", "00:00")).toBe("overdue");
});
it("distinguishes a missed plan from an overdue deadline", () => {
  expect(todaySection({ ...row, scheduled_date: "2035-04-01", due_date: null }, today, "09:00")).toBe(
    "latePlan",
  );
  expect(afterDeadline({ ...row, scheduled_time: "16:00", due_time: "15:00" })).toBe(true);
  expect(afterDeadline({ ...row, scheduled_time: "16:00" })).toBe(false);
});
it.each(["scheduled_time", "due_time"])("rejects %s without its own date", (field) => {
  const fd = new FormData();
  fd.set("title", "Test");
  fd.set(field, "09:15");
  expect(parseTaskInput(fd).success).toBe(false);
});

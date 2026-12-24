import { localDate } from "@/lib/time";
import { redirect } from "next/navigation";
import { getTasks, getTaskLists, getUserAndProfile } from "@/lib/queries";
import { monthRange } from "@/lib/dates";
import { CalendarView } from "@/components/calendar-view";

export default async function CalendarioPage() {
  const { user, profile } = await getUserAndProfile();
  if (!user) redirect("/login");
  const zone = profile?.zone ?? "UTC";
  const today = localDate(zone);

  const [lists, tasks] = await Promise.all([
    getTaskLists(),
    getTasks(monthRange(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1)),
  ]);

  return (
    <>
      <CalendarView lists={lists} tasks={tasks} today={today} zone={zone} />
    </>
  );
}

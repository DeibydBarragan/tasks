import { localDate } from "@/lib/time";
import { redirect } from "next/navigation";
import { getTasks, getTaskLists, getUserAndProfile } from "@/lib/queries";
import { addDaysISO } from "@/lib/dates";
import { UpcomingClient } from "@/components/upcoming-client";

export default async function ProximosPage() {
  const { user, profile } = await getUserAndProfile();
  if (!user) redirect("/login");
  const zone = profile?.zone ?? "UTC";
  const today = localDate(zone);
  const [lists, tasks] = await Promise.all([
    getTaskLists(),
    getTasks({ from: addDaysISO(today, 1), to: addDaysISO(today, 7), context: true }),
  ]);

  return (
    <>
      <UpcomingClient lists={lists} tasks={tasks} today={today} zone={zone} />
    </>
  );
}

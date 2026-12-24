import { localDate } from "@/lib/time";
import { redirect } from "next/navigation";
import { getTasks, getTaskLists, getUserAndProfile } from "@/lib/queries";
import { TodayClient } from "@/components/today-client";

export default async function HoyPage() {
  const { user, profile } = await getUserAndProfile();
  if (!user) redirect("/login");
  const zone = profile?.zone ?? "UTC";
  const today = localDate(zone);
  const [lists, tasks] = await Promise.all([getTaskLists(), getTasks({ today: today, context: true })]);

  return (
    <>
      <TodayClient lists={lists} tasks={tasks} today={today} zone={zone} userId={user.id} />
    </>
  );
}

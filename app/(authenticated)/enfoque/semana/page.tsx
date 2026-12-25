import { redirect } from "next/navigation";
import { getTaskLists, getUserAndProfile } from "@/lib/queries";
import { getFocusRange } from "@/actions/focus";
import { FocusWeek } from "@/features/focus/focus-week";

import { weekOf } from "@/lib/planning";
import { localDate, midnight } from "@/lib/time";
import { addDaysISO } from "@/lib/dates";
export default async function SemanaPage() {
  const { user, profile } = await getUserAndProfile();
  if (!user) redirect("/login");
  const lists = await getTaskLists();
  const zone = profile?.zone ?? "UTC";
  const mon = weekOf(localDate(zone), profile?.weekStart);
  const monDate = new Date(midnight(mon, zone));
  const nextMon = new Date(midnight(addDaysISO(mon, 7), zone));
  const sessions = (await getFocusRange(monDate.toISOString(), nextMon.toISOString())) as {
    id: string;
    task_id: string | null;
    list_id: string | null;
    started_at: string;
    ended_at: string | null;
    duration_seconds: number | null;
    note: string | null;
    tasks: { title: string } | null;
    task_lists: { name: string; color: string } | null;
  }[];

  return (
    <>
      <FocusWeek zone={zone} lists={lists} initialSessions={sessions} initialMonday={mon} />
    </>
  );
}

import { redirect } from "next/navigation";
import { getStreak, getTaskLists, getUserAndProfile } from "@/lib/queries";
import { getFocusRange } from "@/actions/focus";
import { AppShell } from "@/components/app-shell";
import { FocusWeek } from "@/components/focus-week";
import { getDictionary } from "@/lib/i18n/server";

import {localDate,monday,midnight} from "@/lib/time"
import {addDaysISO} from "@/lib/dates"
export default async function SemanaPage() {
  const { user, profile } = await getUserAndProfile();
  if (!user) redirect("/login");
  const [{ lang }, streak, lists] = await Promise.all([
    getDictionary(),
    getStreak(),
    getTaskLists(),
  ]);
 const zone=profile?.zone??"UTC"
 const mon=monday(localDate(zone))
 const monDate=new Date(midnight(mon,zone))
 const nextMon=new Date(midnight(addDaysISO(mon,7),zone))
 const sessions = (await getFocusRange(
    monDate.toISOString(),
    nextMon.toISOString()
  )) as {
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
    <AppShell
      lang={lang}
      name={profile?.name}
      streak={streak}
      className="max-w-xl md:max-w-4xl lg:max-w-6xl xl:max-w-7xl 2xl:max-w-[1536px]"
    >
      <FocusWeek zone={zone} lists={lists} initialSessions={sessions} initialMonday={mon} />
    </AppShell>
  );
}

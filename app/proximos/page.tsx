import { localDate } from "@/lib/time";
import { redirect } from "next/navigation";
import { getDictionary } from "@/lib/i18n/server";
import { getStreak, getTasksViewData, getUserAndProfile } from "@/lib/queries";
import { addDaysISO } from "@/lib/dates";
import { AppShell } from "@/components/app-shell";
import { UpcomingClient } from "@/components/upcoming-client";

export default async function ProximosPage() {
  const { user, profile } = await getUserAndProfile();
  if (!user) redirect("/login");
  const zone = profile?.zone ?? "UTC";
  const today = localDate(zone);
  const [{ lang }, streak, { lists, tasks }] = await Promise.all([
    getDictionary(),
    getStreak(),
    getTasksViewData({ from: addDaysISO(today, 1), to: addDaysISO(today, 7), context: true }),
  ]);

  return (
    <AppShell
      lang={lang}
      name={profile?.name}
      streak={streak}
      className="max-w-xl md:max-w-4xl lg:max-w-6xl xl:max-w-7xl 2xl:max-w-[1536px]"
    >
      <UpcomingClient lists={lists} tasks={tasks} today={today} zone={zone} />
    </AppShell>
  );
}

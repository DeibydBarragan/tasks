import { redirect } from "next/navigation";
import { getTaskLists, getUserAndProfile } from "@/lib/queries";
import { localDate } from "@/lib/time";
import { FocusCalendar } from "@/features/focus/focus-calendar";

export default async function CalendarioEnfoquePage() {
  const { user, profile } = await getUserAndProfile();
  if (!user) redirect("/login");
  const lists = await getTaskLists();

  return (
    <>
      <FocusCalendar lists={lists} zone={profile?.zone ?? "UTC"} today={localDate(profile?.zone ?? "UTC")} />
    </>
  );
}

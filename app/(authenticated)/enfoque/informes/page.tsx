import { redirect } from "next/navigation";
import { getTaskLists, getUserAndProfile } from "@/lib/queries";
import { FocusReports } from "@/features/analytics/focus-reports";

export default async function InformesEnfoquePage() {
  const { user, profile } = await getUserAndProfile();
  if (!user) redirect("/login");
  const lists = await getTaskLists();

  return (
    <>
      <FocusReports firstDay={profile?.weekStart ?? 1} zone={profile?.zone ?? "UTC"} lists={lists} />
    </>
  );
}

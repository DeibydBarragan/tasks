import { redirect } from "next/navigation";
import { z } from "zod";
import { getUserAndProfile } from "@/lib/queries";
import { getPlanning } from "@/actions/planning";
import { localDate } from "@/lib/time";
import { addDaysISO } from "@/lib/dates";
import { weekOf } from "@/lib/planning";
import { Agenda } from "@/features/planning/agenda";

export default async function AgendaPage({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const { user, profile } = await getUserAndProfile();
  if (!user) redirect("/login");
  const today = localDate(profile?.zone ?? "UTC");
  const day = z.iso.date().safeParse((await searchParams).day).data ?? today;
  const first = weekOf(day, profile?.weekStart ?? 1);
  const data = await getPlanning(first, addDaysISO(first, 6));
  return <Agenda key={first} data={data} first={first} today={today} />;
}

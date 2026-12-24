import { redirect } from "next/navigation";
import { getDictionary } from "@/lib/i18n/server";
import { getStreak, getTaskPage,getTaskLists, getUserAndProfile } from "@/lib/queries";
import { AppShell } from "@/components/app-shell";
import { TasksClient } from "@/components/tasks-client";

export default async function TareasPage() {
  const { user, profile } = await getUserAndProfile();
  if (!user) redirect("/login");
  const [{ lang }, streak, lists, initial] = await Promise.all([getDictionary(), getStreak(), getTaskLists(),getTaskPage({sort:"due_date",done:false,context:true},null,40)]);

  return (
    <AppShell
      lang={lang}
      name={profile?.name}
      streak={streak}
      className="max-w-xl md:max-w-4xl lg:max-w-6xl xl:max-w-7xl 2xl:max-w-[1536px]"
    >
      <TasksClient lists={lists} initial={initial} />
    </AppShell>
  );
}


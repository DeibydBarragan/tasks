import { redirect } from "next/navigation";
import { getTaskPage, getTaskLists, getUserAndProfile } from "@/lib/queries";
import { TasksClient } from "@/features/tasks/tasks-client";

export default async function TareasPage() {
  const { user } = await getUserAndProfile();
  if (!user) redirect("/login");
  const [lists, initial] = await Promise.all([
    getTaskLists(),
    getTaskPage({ sort: "due_date", done: false, context: true }, null, 40),
  ]);

  return (
    <>
      <TasksClient lists={lists} initial={initial} />
    </>
  );
}

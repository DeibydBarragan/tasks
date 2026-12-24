import { redirect } from "next/navigation";
import { getTasks, getTaskLists, getUserAndProfile } from "@/lib/queries";
import { EisenhowerMatrix } from "@/components/eisenhower-matrix";

export default async function EisenhowerPage() {
  const { user } = await getUserAndProfile();
  if (!user) redirect("/login");
  const [lists, tasks] = await Promise.all([getTaskLists(), getTasks()]);

  return (
    <>
      <EisenhowerMatrix lists={lists} tasks={tasks} />
    </>
  );
}

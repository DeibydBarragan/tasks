import { redirect } from "next/navigation";
import { getMatrixPages, getTaskLists, getUserAndProfile } from "@/lib/queries";
import { EisenhowerMatrix } from "@/features/tasks/eisenhower-matrix";

export default async function EisenhowerPage() {
  const { user } = await getUserAndProfile();
  if (!user) redirect("/login");
  const [lists, initial] = await Promise.all([
    getTaskLists(),
    getMatrixPages({ sort: "priority", done: false }),
  ]);

  return (
    <>
      <EisenhowerMatrix lists={lists} initial={initial} />
    </>
  );
}

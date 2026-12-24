import type { PriorityLevel, TaskList } from "@/lib/types";
import { ListIcon } from "@/features/lists/list-icon";

const PRIORITY_COLORS: Record<PriorityLevel, string> = {
  1: "#EF4444",
  2: "#F97316",
  3: "#EAB308",
  4: "#64748B",
};

export function priorityColor(p: PriorityLevel): string {
  return PRIORITY_COLORS[p] ?? PRIORITY_COLORS[4];
}

export function TaskListBadge({
  list,
  truncate = false,
}: {
  list: TaskList | null | undefined;
  truncate?: boolean;
}) {
  if (!list) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted" title={list.name}>
      <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: list.color }} />
      <ListIcon icon={list.icon} size={12} />
      <span className={truncate ? "truncate max-w-[140px] sm:max-w-[220px]" : "break-words"}>
        {list.name}
      </span>
    </span>
  );
}

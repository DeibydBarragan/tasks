"use client";

import { loadPage } from "@/actions/pages";
import type { TaskPage } from "@/lib/task-page";
import { useRef, useMemo, useState, useTransition, useEffect } from "react";
import { Trash2 } from "lucide-react";
import { Button, Spinner, toast } from "@heroui/react";
import { ListIcon } from "@/components/list-icon";
import { ListPills } from "@/components/list-pills";
import { ListFormModal } from "@/components/list-form-modal";
import { DeleteModal } from "@/components/delete-modal";
import { TaskFormModal } from "@/components/task-form-modal";
import { TaskListGroup } from "@/components/today-client";
import { TaskToolbar } from "@/components/task-toolbar";
import { TaskChainTrack } from "@/components/task-chain-track";
import { TaskKanban } from "@/components/task-kanban";
import { ViewSwitch } from "@/components/view-switch";
import { useViewMode } from "@/components/use-view-mode";
import { useLang } from "@/components/language";
import { FadeIn } from "@/components/animated";
import type { SortOption, Task, TaskList } from "@/lib/types";
import { applyTaskFilters } from "@/lib/task-filters";
import { buildTaskChains } from "@/lib/chains";
import { deleteList } from "@/actions/lists";
import { archiveList,clearCompleted } from "@/actions/tasks";

export function TasksClient({ lists, initial }: { lists: TaskList[]; initial: TaskPage }) {
  const { lang, t } = useLang();
  const [activeListId, setActiveListId] = useState<string | "all">("all");
  const [query, setQuery] = useState("");
  const [showCompleted, setShowCompleted] = useState(false);
  const [sort, setSort] = useState<SortOption>("due_date");
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, startClearing] = useTransition();
  const [viewMode, setViewMode] = useViewMode("tasks-tareas-view");
  const [limit, setLimit] = useState(40);
  const [page, setPage] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const loaded = useRef({ initial, key: "", page: initial });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      async () => {
        setBusy(true);
        try {
          const filters = {
            q: query.trim(),
            list: viewMode === "kanban" ? "all" : activeListId,
            done: showCompleted,
            sort,
          };
          const key = JSON.stringify([filters, viewMode]);
          const useInitial =
            viewMode === "list" &&
            !filters.q &&
            filters.list === "all" &&
            !showCompleted &&
            sort === "due_date";
          const saved = loaded.current;
          let next =
            saved.initial === initial && saved.key === key && saved.page.items.length < limit
              ? saved.page
              : useInitial
                ? initial
                : await loadPage(filters, null);
          while (
            current &&
            next.items.length < next.total &&
            (viewMode !== "list" || next.items.length < limit)
          ) {
            const more = await loadPage(filters, next.cursor);
            if (!more.items.length) throw Error("Incomplete page");
            next = {
              ...more,
              items: [...next.items, ...more.items],
              context: [...next.context, ...more.context],
            };
          }
          if (current) {
            loaded.current = { initial, key, page: next };
            setPage(next);
            setFailed(false);
          }
        } catch {
          if (current) setFailed(true);
        } finally {
          if (current) setBusy(false);
        }
      },
      query ? 180 : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [initial, query, activeListId, sort, showCompleted, limit, viewMode, retry]);
  const tasks = useMemo(
    () => Array.from(new Map([...page.items, ...page.context].map((t) => [t.id, t])).values()),
    [page],
  );
  const listById = useMemo(() => new Map(lists.map((l) => [l.id, l])), [lists]);

  const visible = page.items;
  const activeList = activeListId === "all" ? null : (listById.get(activeListId) ?? null);
  const pendingCount = page.pending;
  const completedCount = page.completed;

  const chainCandidates = useMemo(
    () => applyTaskFilters(page.items, { query, showCompleted: true, sort, lang }),
    [page.items, query, sort, lang],
  );
  const flowChains = useMemo(() => buildTaskChains(tasks), [tasks]);
  const chainedIds = useMemo(
    () => new Set(flowChains.flatMap((ch) => ch.tasks.map((t) => t.id))),
    [flowChains],
  );
  const flowStandalone = useMemo(
    () =>
      chainCandidates
        .filter((t) => !chainedIds.has(t.id))
        .filter((t) => showCompleted || t.status !== "completed")
        .filter(
          (t) =>
            activeListId === "all" || t.list_id === activeListId || (activeListId === "none" && !t.list_id),
        ),
    [chainCandidates, chainedIds, showCompleted, activeListId],
  );
  const matched = useMemo(() => new Set(page.items.map((t) => t.id)), [page.items]);
  const isInChainScope = useMemo(() => (t: Task) => matched.has(t.id), [matched]);
  const kanbanTasks = useMemo(
    () => applyTaskFilters(page.items, { query, showCompleted, sort, lang }),
    [page.items, query, showCompleted, sort, lang],
  );

  return (
    <div className="flex flex-col gap-5">
      <FadeIn>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-balance">{t.all.title}</h1>
            <p className="mt-1 text-sm text-muted">
              {pendingCount === 0 && !query
                ? t.all.empty
                : `${pendingCount} ${pendingCount === 1 ? t.all.pending : t.all.pendingPl}${
                    completedCount > 0
                      ? ` · ${completedCount} ${completedCount === 1 ? t.all.doneSing : t.all.donePl}`
                      : ""
                  }`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <ViewSwitch
              mode={viewMode}
              onChange={(v) => {
                setLimit(40);
                setViewMode(v);
              }}
            />
            <ListFormModal />
            <TaskFormModal lists={lists} tasks={tasks} defaultListId={activeList?.id} />
          </div>
        </div>
      </FadeIn>

      <FadeIn delay={0.03}>
        <TaskToolbar
          query={query}
          onQuery={(v) => {
            setLimit(40);
            setQuery(v);
          }}
          showCompleted={showCompleted}
          onShowCompleted={(v) => {
            setLimit(40);
            setShowCompleted(v);
          }}
          sort={sort}
          onSort={(v) => {
            setLimit(40);
            setSort(v);
          }}
        />
      </FadeIn>

      {viewMode !== "kanban" && (
        <FadeIn delay={0.05}>
          <ListPills
            counts={page.counts ?? {}}
            lists={lists}
            tasks={tasks}
            value={activeListId}
            onChange={(v) => {
              setLimit(40);
              setActiveListId(v);
            }}
          />
        </FadeIn>
      )}

      {failed ? (
        <Button onPress={() => setRetry((r) => r + 1)}>{t.task.saveFail} ↻</Button>
      ) : busy ? (
        <Spinner />
      ) : viewMode === "chain" ? (
        <TaskChainTrack
          chains={flowChains}
          standalone={flowStandalone}
          lists={lists}
          tasks={tasks}
          isInScope={isInChainScope}
          showCompleted={showCompleted}
        />
      ) : viewMode === "kanban" ? (
        <TaskKanban lists={lists} tasks={kanbanTasks} sort={sort} />
      ) : (
        <>
          {activeList && (
            <div className="flex items-center justify-between rounded-2xl border border-border bg-surface px-4 py-2.5">
              <span className="inline-flex items-center gap-2 text-sm font-medium">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: activeList.color }} />
                <ListIcon icon={activeList.icon} size={16} />
                {activeList.name}
              </span>
              <span className="flex items-center gap-1">
                <Button size="sm" variant="ghost" onPress={async()=>{if(!(await archiveList(activeList.id,true)).ok)toast.danger(t.task.saveFail);else setActiveListId("all")}}>{lang==="es"?"Archivar":"Archive"}</Button>
                <ListFormModal list={activeList} triggerLabel={t.lists.edit} />
                <DeleteModal
                  title={t.lists.deleteTitle}
                  message={`«${activeList.name}» ${t.lists.deleteMsg}`}
                  ariaLabel={`${t.lists.deleteTitle}: ${activeList.name}`}
                  onConfirm={async () => {
                    if ((await deleteList(activeList.id)).error) {
                      toast.danger(t.task.saveFail);
                      return;
                    }
                    setActiveListId("all");
                  }}
                />
              </span>
            </div>
          )}

          {visible.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-8 text-center">
              <p className="text-4xl" aria-hidden>
                {query ? "∅" : "○"}
              </p>
              <p className="mt-2 font-medium">{query ? t.all.noResults : t.all.noTasks}</p>
              <p className="mt-1 text-sm text-muted">{query ? t.all.searchHint : t.all.newHint}</p>
            </div>
          ) : (
            <>
              <TaskListGroup tasks={visible} lists={lists} allTasks={tasks} sortable={{ sort }} />
              {page.total > visible.length && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="self-center rounded-xl glass-btn px-5 font-semibold"
                  onPress={() => setLimit((l) => l + 40)}
                >
                  {t.all.showMore} ({page.total - visible.length})
                </Button>
              )}
            </>
          )}
        </>
      )}

      {/* Historial de completadas: limpiar */}
      {completedCount > 0 && (
        <div className="flex items-center justify-between rounded-2xl border border-border bg-surface px-4 py-2.5">
          <p className="text-xs text-muted">
            {completedCount} {completedCount === 1 ? t.all.doneSing : t.all.donePl} ({t.all.history}).{" "}
            {t.all.historyHint}
          </p>
          {clearOpen ? (
            <span className="flex items-center gap-2">
              <span className="text-xs font-medium">{t.all.clearAsk}</span>
              <Button
                size="sm"
                variant="danger"
                className="rounded-xl font-semibold min-w-24"
                isDisabled={clearing}
                onPress={() => {
                  startClearing(async () => {
                    const res = await clearCompleted();
                    if (res?.error) toast.danger(t.task.saveFail);
                    else setClearOpen(false);
                  });
                }}
              >
                {clearing ? (
                  <span className="flex items-center gap-1.5">
                    <Spinner size="sm" color="current" />
                    <span>{t.all.confirm}…</span>
                  </span>
                ) : (
                  t.all.confirm
                )}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="rounded-xl"
                isDisabled={clearing}
                onPress={() => setClearOpen(false)}
              >
                {t.all.no}
              </Button>
            </span>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              className="rounded-xl text-muted hover:text-danger"
              onPress={() => setClearOpen(true)}
            >
              <Trash2 size={14} className="mr-1" />
              {t.all.clear}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

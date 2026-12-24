// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useFocusRange } from "@/features/focus/use-range";
import { useScopedTasks } from "@/features/tasks/use-scoped-tasks";
import type { Task } from "@/lib/types";
import { loadScope } from "@/actions/pages";
import { dictionaries } from "@/lib/i18n/dictionaries";
vi.mock("@/actions/pages", () => ({ loadScope: vi.fn() }));
vi.mock("@/components/language", () => ({ useLang: () => ({ t: dictionaries.es }) }));
vi.mock("@heroui/react", () => ({ toast: { danger: vi.fn() } }));
afterEach(() => {
  vi.unstubAllGlobals();
});

it("ignores late months and never displays a previous month's tasks in the new window", async () => {
  let finish!: (rows: Task[]) => void;
  vi.mocked(loadScope)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce([{ id: "march" } as Task]);
  const january = [{ id: "january" } as Task];
  const view = renderHook(
    (month) => useScopedTasks(january, "01", month, { from: "2026-" + month + "-01" }),
    { initialProps: "02" },
  );
  expect(view.result.current).toEqual([]);
  view.rerender("03");
  await waitFor(() => expect(view.result.current[0]?.id).toBe("march"));
  await act(async () => finish([{ id: "february" } as Task]));
  expect(view.result.current[0].id).toBe("march");
  view.unmount();
});

it("cancels stale focus requests, reuses the initial week and retries errors", async () => {
  let finish!: (response: Response) => void;
  const fetcher = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce(new Response("", { status: 500 }))
    .mockResolvedValueOnce(Response.json({ sessions: [{ id: "current" }] }));
  vi.stubGlobal("fetch", fetcher);
  const view = renderHook((day) => useFocusRange(day, day + 1000, day === 0 ? [] : undefined), {
    initialProps: 0,
  });
  expect(fetcher).not.toHaveBeenCalled();
  view.rerender(1000);
  view.rerender(2000);
  expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
  await waitFor(() => expect(view.result.current.failed).toBe(true));
  await act(async () => view.result.current.reload());
  expect(view.result.current.raw[0].id).toBe("current");
  await act(async () => finish(Response.json({ sessions: [{ id: "stale" }] })));
  expect(view.result.current.raw[0].id).toBe("current");
  view.unmount();
});

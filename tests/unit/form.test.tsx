// @vitest-environment jsdom
import { it, vi, expect } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TaskFormModal } from "@/features/tasks/task-form-modal";
import { getTaskReminders } from "@/actions/tasks";
import type { Task } from "@/lib/types";
import { dictionaries } from "@/lib/i18n/dictionaries";
vi.mock("@/components/language", () => ({ useLang: () => ({ t: dictionaries.es, lang: "es" }) }));
vi.mock("@/actions/tasks", () => ({ getTaskReminders: vi.fn() }));
vi.mock("@/actions/pages", () => ({ taskOptions: vi.fn() }));
vi.mock("@/components/ui/searchable-select", () => ({ SearchableSelect: () => null }));
vi.mock("@/heroui/react", () => ({
  Button: ({ onPress, children }: { onPress: () => void; children: React.ReactNode }) => (
    <button onClick={onPress}>{children}</button>
  ),
  Spinner: () => null,
  TextField: () => null,
  Input: () => null,
  Label: () => null,
}));
it("locks submit until reminders load, offers retry and ignores late drafts", async () => {
  const task = { id: "one", title: "One", checklist: [], priority: 4 } as unknown as Task;
  let finish!: () => void;
  vi.mocked(getTaskReminders)
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () =>
            resolve({
              ok: true,
              error: undefined,
              data: [
                {
                  id: "old",
                  anchor: "absolute",
                  minutes_before: null,
                  sent: false,
                  remind_at: new Date().toISOString(),
                },
              ],
              affected: 1,
              version: null,
            });
        }),
    )
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValue({ ok: true, error: undefined, data: [], affected: 0, version: null });
  render(<TaskFormModal initial={task} lists={[]} tasks={[task]} triggerLabel="Open" />);
  fireEvent.click(screen.getByText("Open"));
  const submit = () => document.querySelector<HTMLButtonElement>('button[form="task-form"]');
  expect(submit()?.disabled).toBe(true);
  fireEvent.keyDown(document, { key: "Escape" });
  await waitFor(() => expect(submit()).toBeNull());
  fireEvent.click(screen.getByText("Open"));
  const retry = await screen.findByText(/↻/);
  expect(submit()?.disabled).toBe(true);
  fireEvent.click(retry);
  await waitFor(() => expect(submit()?.disabled).toBe(false));
  finish();
  await Promise.resolve();
  expect(document.querySelector('input[type="datetime-local"]')).toBeNull();
});

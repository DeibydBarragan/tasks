// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { FocusProvider } from "@/features/focus/focus-provider";
vi.mock("next/navigation", () => ({ usePathname: () => "/hoy" }));
vi.mock("@/actions/tasks", () => ({ setTodayChecklistItem: vi.fn() }));
vi.mock("@/actions/focus", () => ({ stopFocus: vi.fn() }));
vi.mock("@/components/language", () => ({ useLang: () => ({ lang: "es", t: {} }) }));
vi.mock("@heroui/react", () => ({ Button: () => null, Spinner: () => null, toast: {} }));

it("suspends polling and cross-tab fetches in background and reconciles on return", async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn(async () => Response.json({ active: null }));
  vi.stubGlobal("fetch", fetcher);
  const signal = { onmessage: () => {}, close: vi.fn(), postMessage: vi.fn() };
  vi.stubGlobal(
    "BroadcastChannel",
    class {
      constructor() {
        return signal;
      }
    },
  );
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  const view = render(
    <FocusProvider>
      <span />
    </FocusProvider>,
  );
  try {
    await act(async () => {
      signal.onmessage();
      await vi.advanceTimersByTimeAsync(270000);
    });
    expect(fetcher).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    await act(async () => {
      signal.onmessage();
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(signal.postMessage).not.toHaveBeenCalled();
  } finally {
    view.unmount();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    visibility.mockRestore();
  }
  expect(signal.close).toHaveBeenCalledOnce();
});

// @vitest-environment jsdom
import { useState } from "react";
import { it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { GlassModal } from "@/components/ui/glass-modal";
import { dictionaries } from "@/lib/i18n/dictionaries";
vi.mock("@/components/language", () => ({ useLang: () => ({ t: dictionaries.es }) }));
vi.mock("@heroui/react", () => ({ Button: () => null }));

function Nested() {
  const [level, setLevel] = useState(0);
  return (
    <>
      <button onClick={() => setLevel(1)}>Open</button>
      <GlassModal title="First" isOpen={level >= 1} onClose={() => setLevel(0)}>
        <button onClick={() => setLevel(2)}>Another</button>
        <GlassModal title="Second" isOpen={level === 2} onClose={() => setLevel(1)}>
          Inner
        </GlassModal>
      </GlassModal>
    </>
  );
}

it("dismisses only the top dialog and returns focus through both levels", () => {
  const view = render(<Nested />);
  try {
    const opener = screen.getByText("Open");
    opener.focus();
    fireEvent.click(opener);
    const inner = screen.getByText("Another");
    inner.focus();
    fireEvent.click(inner);
    expect(document.activeElement).toBe(screen.getByRole("dialog", { name: "Second" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(document.activeElement).toBe(inner);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.activeElement).toBe(opener);
    expect(document.body.style.overflow).toBe("");
  } finally {
    view.unmount();
  }
});

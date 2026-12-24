"use client";
import { createContext, useContext } from "react";
import type { ActiveFocus } from "@/lib/types";
type Ctx = {
  progress: number | null;
  setProgress: (value: number | null) => void;
  active: ActiveFocus | null;
  refresh: () => Promise<void>;
  stopping: boolean;
  stop: () => Promise<void>;
  focusExpanded: boolean;
  setFocusExpanded: (value: boolean) => void;
};

export const FocusCtx = createContext<Ctx>({
  progress: null,
  setProgress: () => {},
  active: null,
  refresh: async () => {},
  stopping: false,
  stop: async () => {},
  focusExpanded: false,
  setFocusExpanded: () => {},
});

export function useFocus() {
  return useContext(FocusCtx);
}

"use client";

import { useSyncExternalStore } from "react";
import { useFocus } from "./context";
import { displaySeconds } from "@/lib/focus-timer";
import { formatElapsed } from "./elapsed";

// Only clock labels subscribe. An inactive or hidden page has no ticking interval.
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
function tick() {
  listeners.forEach((listener) => listener());
}
function visibility() {
  clearInterval(timer);
  if (document.visibilityState !== "hidden" && listeners.size) {
    timer = setInterval(tick, 1000);
    tick();
  }
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    document.addEventListener("visibilitychange", visibility);
    visibility();
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
    }
  };
}
const idle = () => () => {};

export function useElapsed() {
  const { active } = useFocus();
  const start = active?.session.started_at;
  return useSyncExternalStore(
    start ? subscribe : idle,
    () => (active ? displaySeconds(active.session) : 0),
    () => active?.elapsed_seconds ?? 0,
  );
}

export function ClockLabel() {
  return <>{formatElapsed(useElapsed())}</>;
}

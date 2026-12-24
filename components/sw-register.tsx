"use client";

import { useEffect } from "react";

import { rememberPushLanguage } from "@/features/notifications/language";
import type { Lang } from "@/lib/i18n/dictionaries";

export function ServiceWorkerRegister({ lang }: { lang: Lang }) {
  useEffect(() => {
    void rememberPushLanguage(lang);
  }, [lang]);
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}

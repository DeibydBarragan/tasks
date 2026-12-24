"use client";

import { TodayContext, useToday } from "@/components/use-today";
import { AppNav } from "@/components/app-nav";
import { LanguageProvider } from "@/components/language";
import { MotionProvider } from "@/components/ui/animated";
import { FocusProvider } from "@/features/focus/focus-provider";
import { signOut } from "@/actions/auth";
import type { Streak } from "@/lib/types";
import type { Lang } from "@/lib/i18n/dictionaries";

export function AppShell({
  lang,
  serverToday,
  zone,
  name,
  streak,
  children,
  className,
}: {
  lang: Lang;
  serverToday: string;
  zone: string;
  name?: string | null;
  streak: Streak;
  children: React.ReactNode;
  className?: string;
}) {
  const today = useToday(serverToday, zone);
  const containerClass = className ?? "max-w-xl md:max-w-4xl lg:max-w-6xl xl:max-w-7xl 2xl:max-w-[1536px]";
  return (
    <LanguageProvider lang={lang}>
      <TodayContext.Provider value={today}>
        <MotionProvider>
          <FocusProvider>
            <AppNav name={name} streak={streak} onSignOut={() => signOut()} containerClass={containerClass} />
            <main
              id="main-content"
              className={`mx-auto flex w-full flex-col gap-5 px-4 sm:px-6 py-6 transition-all duration-300 ${containerClass}`}
            >
              {children}
            </main>
          </FocusProvider>
        </MotionProvider>
      </TodayContext.Provider>
    </LanguageProvider>
  );
}

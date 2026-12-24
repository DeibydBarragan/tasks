"use client";
import { useSyncExternalStore } from "react";
import { dictionaries, LANG_COOKIE } from "@/lib/i18n/dictionaries";

const subscribe = () => () => {};
function language() {
  try {
    return document.cookie.split("; ").includes(LANG_COOKIE + "=en") ? "en" : "es";
  } catch {
    return "es";
  }
}

export default function GlobalError({ retry }: { retry: () => void }) {
  const lang = useSyncExternalStore(subscribe, language, () => "es" as const);
  const t = dictionaries[lang];
  return (
    <html lang={lang}>
      <body>
        <main role="alert">
          <h1>Tasks</h1>
          <p>{t.validation.appFail}</p>
          <button onClick={retry}>{t.focus.retry}</button>
        </main>
      </body>
    </html>
  );
}

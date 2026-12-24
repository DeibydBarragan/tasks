import type { Lang } from "@/lib/i18n/dictionaries";
import { es, en } from "@/lib/i18n/notifications";

// Keep only public labels on this device. The worker can read them with no open tabs.
export async function rememberPushLanguage(lang: Lang) {
  try {
    const cache = await caches.open("tasks-preferences-v1");
    const { reminderTitle, overdue, pendingOne, pendingMany } = (lang === "en" ? en : es).push;
    await cache.put("/push-labels", Response.json({ reminderTitle, overdue, pendingOne, pendingMany }));
  } catch {
    // Private browsing may disable storage. Push payloads include a fallback.
  }
}

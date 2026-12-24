/* tasks service worker: instalable + shell rapido.
   - Navegacion y API: siempre a red (datos frescos).
   - Estaticos (_next/static, iconos, fuentes, manifest): stale-while-revalidate. */
const CACHE = "tasks-static-v1";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith("tasks-static-") && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/favicon.ico" ||
    /\.(?:png|jpg|jpeg|svg|gif|webp|woff|woff2|ttf)$/.test(url.pathname)
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!isStaticAsset(url)) return; // HTML y API: passthrough a red

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      const network = fetch(request)
        .then((res) => {
          if (res && res.ok) cache.put(request, res.clone());
          return res;
        })
        .catch(() => undefined);
      return cached || (await network) || fetch(request);
    })()
  );
});


/* Push: muestra la notificacion y abre la app al tocarla. */
async function showPush(data) {
  try {
    const labels = await (await caches.match("/push-labels", { cacheName: "tasks-preferences-v1" }))?.json();
    if (labels && data.kind === "reminder") data.title = labels.reminderTitle;
    if (labels && data.kind === "overdue" && Number.isInteger(data.count)) {
      data.title = labels.overdue;
      data.body = data.count === 1 ? labels.pendingOne : labels.pendingMany.replace("{count}", data.count);
    }
  } catch {
    // Use the original notification when the preference is unavailable.
  }
  const title = data.title || "tasks";
  return self.registration.showNotification(title, {
    tag: data.tag,
    body: data.body || "",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: { url: data.url || "/hoy" },
  });
}

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  event.waitUntil(showPush(data || {}));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/hoy";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) { c.focus(); return c.navigate ? c.navigate(url) : undefined; }
      }
      return self.clients.openWindow(url);
    })
  );
});

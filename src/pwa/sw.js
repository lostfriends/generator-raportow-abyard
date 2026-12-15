/* Service worker aplikacji Abyard — umożliwia instalację jako aplikacja (PWA).
   Strategia: NETWORK-FIRST dla plików aplikacji z tej samej domeny — zawsze świeża
   wersja po wdrożeniu (jak dotychczasowe Cache-Control: must-revalidate); kopia
   z cache tylko gdy nie ma sieci. Zapytania do Supabase i innych domen
   przechodzą bez udziału SW (nic z danych nie trafia do cache). */
const CACHE = "abyard-app-v2"; // v2: powiadomienia push

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, CDN — bez SW
  e.respondWith((async () => {
    try {
      const res = await fetch(req, { cache: "no-cache" });
      if (res.ok && res.type === "basic") {
        const kopia = res.clone();
        caches.open(CACHE).then((c) => c.put(req, kopia)).catch(() => {});
      }
      return res;
    } catch (err) {
      const z = await caches.match(req, { ignoreSearch: true })
        || (req.mode === "navigate" ? await caches.match("/") || await caches.match("/index.html") : null);
      if (z) return z;
      if (req.mode === "navigate") {
        return new Response("<!DOCTYPE html><meta charset=utf-8><meta name=viewport content='width=device-width'><body style='font-family:system-ui;padding:32px;background:#F4F2EE'><h2>Brak połączenia z internetem</h2><p>Aplikacja Abyard potrzebuje sieci. Sprawdź połączenie i odśwież.</p>",
          { headers: { "Content-Type": "text/html; charset=utf-8" } });
      }
      throw err;
    }
  })());
});

/* Powiadomienia push (np. „Wpłata: …” po oznaczeniu zapłaty przez Księgowość).
   Treść przychodzi z Edge Function `powiadomienia-push`: { tytul, tekst, url, tag }. */
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { tekst: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.tytul || "Abyard", {
    body: d.tekst || "",
    icon: "/ikona-192.png",
    badge: "/ikona-192.png",
    tag: d.tag || undefined,
    data: { url: d.url || "/" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const cel = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil((async () => {
    const okna = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const o of okna) {
      if (new URL(o.url).origin === self.location.origin) {
        await o.focus();
        try { await o.navigate(cel); } catch {}
        return;
      }
    }
    await self.clients.openWindow(cel);
  })());
});

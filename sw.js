// Yalnızca sabah bildirimi için; sayfayı önbelleğe almaz.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || "MKE", { body: d.body || "", icon: "./icon-192.png?v=2", badge: "./icon-192.png?v=2", tag: "mke-gunluk", lang: "tr" }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => {
    const url = new URL("./?takvim=1", self.registration.scope).href, w = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (w.length) { await w[0].focus(); w[0].postMessage("takvim"); } else await self.clients.openWindow(url);
  })());
});

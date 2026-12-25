/* Trustbaazaar CRM: network-first shell. No private content is stored by the worker. */
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

const offlinePage = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Trustbaazaar CRM — Offline</title>
<style>body{font:16px system-ui,sans-serif;margin:0;background:#fff;color:#073C86;display:grid;place-items:center;min-height:100vh}main{max-width:420px;padding:28px}a{display:inline-block;color:#073C86;padding:10px 0}</style>
<main><h1>You're offline</h1><p>Reconnect to the internet to use Trustbaazaar CRM.</p><p>Customer data and messages are not stored for offline access.</p><a href="/dashboard">Try again</a></main></html>`;

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== "GET" || request.mode !== "navigate" ||
      url.pathname.startsWith("/api/") || url.pathname === "/auth/callback" ||
      url.pathname === "/reset-password" || url.pathname.startsWith("/join/")) return;

  event.respondWith(fetch(request).catch(() => new Response(offlinePage, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  })));
});

// Push data is encrypted in transit; lock-screen copy contains no PII.
function safeNotificationHref(value) {
  const allowed = ["/notifications", "/inbox", "/website-orders?journey=1", "/order-viewer", "/order-viewer?assigned=1"];
  if (typeof value !== "string") return "/notifications";
  if (allowed.includes(value)) return value;
  if (/^\/inbox\?c=[a-f0-9-]{36}$/i.test(value)) return value;
  return "/notifications";
}
self.addEventListener("push", event => {
  event.waitUntil((async () => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch { /* Show generic alert. */ }
    await self.registration.showNotification("Trustbaazaar CRM", {
      body: typeof data.body === "string" ? data.body.slice(0, 180) : "Open CRM to view your latest updates.",
      icon: "/crm-pwa/icon-192.png",
      badge: "/crm-pwa/icon-192.png",
      tag: data.tag === "tbcrm-test" ? "tbcrm-test" : "tbcrm-activity",
      data: { href: safeNotificationHref(data.href) },
    });
    if (self.navigator && self.navigator.setAppBadge) {
      try { await self.navigator.setAppBadge(Number.isInteger(data.count) ? Math.max(1, Math.min(99, data.count)) : 1); } catch { /* not supported */ }
    }
  })());
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const href = safeNotificationHref(event.notification.data && event.notification.data.href);
  event.waitUntil((async () => {
    if (self.navigator && self.navigator.clearAppBadge) {
      try { await self.navigator.clearAppBadge(); } catch { /* not supported */ }
    }
    const target = new URL(href, self.location.origin).href;
    const clients = await self.clients.matchAll({type:"window", includeUncontrolled:true});
    const existing = clients.find(client => client.url === target);
    if (existing) { await existing.focus(); return; }
    const app = clients.find(client => new URL(client.url).origin === self.location.origin);
    if (app && app.navigate) { await app.navigate(target); await app.focus(); return; }
    await self.clients.openWindow(target);
  })());
});

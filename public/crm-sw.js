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

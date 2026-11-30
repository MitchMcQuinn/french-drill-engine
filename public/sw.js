/* Network-first pass-through. Exists so Chromium can install the origin as an app.
   Do not cache Next.js assets — always go to the network. */
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/_next/webpack-hmr")) return;
  if (request.headers.get("accept")?.includes("text/event-stream")) return;

  event.respondWith(
    fetch(request).catch(
      () =>
        new Response("French Drill Engine is offline.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        })
    )
  );
});

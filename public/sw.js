// Minimal service worker: makes the site installable.
// It deliberately caches NOTHING, so account data is never stored offline.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {
  // Pass-through: let the network handle every request.
});

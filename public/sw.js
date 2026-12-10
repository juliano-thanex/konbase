// Konbase service worker.
// For now it only makes the app installable and passes requests through.
// The offline photo queue is added in build step 10.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {
  // Network as normal.
});

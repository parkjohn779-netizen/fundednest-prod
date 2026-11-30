// Deliberately does not cache anything. This app shows live prices and
// account state - serving a stale cached response could show a trader a
// wrong balance or price. The fetch handler exists only because it's
// required for install-prompt eligibility on Chromium browsers; every
// request just passes straight through to the network.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  event.respondWith(fetch(event.request));
});

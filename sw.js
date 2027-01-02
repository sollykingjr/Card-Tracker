// ── sw.js — notifications only. No caching, so the app loads exactly as before.
self.addEventListener('push', event => {
  if (event.notification) return; // iPhone already has the alert and its link
  const data = event.data ? event.data.json() : {};
  const n = data.notification || {};
  event.waitUntil(self.registration.showNotification(n.title || 'Card Tracker', {
    body: n.body || '', icon: 'icons/icon-192.png', data: { url: n.navigate }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data?.url || event.notification.navigate || self.registration.scope;
  event.waitUntil(self.clients.openWindow(url));
});

self.addEventListener('install', () => self.skipWaiting());

/* Shows the store's reminder and opens the customer's card. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.title || 'ولف ولاء', { body: d.body || 'بطاقتك تنتظرك', lang: 'ar', dir: 'rtl', tag: 'absent-' + (d.code || ''), data: { code: d.code || '' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow('/join.html?code=' + encodeURIComponent(e.notification.data.code)));
});

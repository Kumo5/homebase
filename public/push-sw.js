// Benachrichtigungen (Block H). Der erzeugte Service Worker lädt diese Datei mit (vite.config.ts, importScripts).
const APP = new URL('./', self.location.href).href;

/** Nur Adressen der App, sonst die Startseite */
function inApp(address) {
  try {
    const url = new URL(address ?? '', APP).href;
    return url.startsWith(APP) ? url : APP;
  } catch {
    return APP;
  }
}

self.addEventListener('push', (event) => {
  let note = {};
  try {
    note = event.data?.json()?.notification ?? {};
  } catch {
    // unlesbar: Trotzdem etwas zeigen, sonst entziehen Browser die Erlaubnis
  }
  const { title, body, tag } = note;
  event.waitUntil(
    self.registration.showNotification(title || 'Homebase', {
      body: body || '',
      lang: 'de',
      icon: `${APP}pwa-192x192.png`,
      badge: `${APP}badge-96x96.png`,
      // Liegt die von gestern noch da, soll die neue trotzdem auffallen
      ...(tag ? { tag, renotify: true } : {}),
      data: { url: inApp(note.navigate) },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(open(event.notification.data?.url ?? APP));
});

/** Läuft die App schon, springt sie selbst zur Seite (shared/push/PushListener.tsx): So geht dort nichts Ungespeichertes verloren */
async function open(url) {
  const windows = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((w) => w.url.startsWith(APP));
  const known = windows.find((w) => w.focused) ?? windows[0];
  if (known) {
    try {
      await known.focus();
      known.postMessage({ type: 'homebase-open', url });
      return;
    } catch {
      // Fenster ist gerade weg: neu öffnen
    }
  }
  await self.clients.openWindow(url);
}

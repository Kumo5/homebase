import { useEffect } from 'react';
import { toast } from 'sonner';
import { notify, UPDATE_TOAST_ID } from '@/shared/ui/notify';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { t } from '@/shared/i18n';
import { reportError } from '@/shared/errors/errors';

/** Wie oft nach einer neuen Version gesucht wird, solange die App offen ist */
const UPDATE_CHECK_MS = 60 * 60 * 1000;

/**
 * Meldet sich, wenn eine neue Version bereitliegt („Neue Version verfügbar – Aktualisieren“).
 * Ohne Klick wird nichts ausgetauscht, damit keine Eingabe verloren geht.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      window.setInterval(() => {
        if (navigator.onLine) registration.update().catch(() => undefined);
      }, UPDATE_CHECK_MS);
    },
    onRegisterError(error) {
      reportError(error, 'Service Worker');
    },
  });

  useEffect(() => {
    if (!needRefresh) return;
    toast(t('pwa.update.text'), {
      id: UPDATE_TOAST_ID,
      duration: Infinity,
      action: { label: t('pwa.update.action'), onClick: () => void updateServiceWorker(true) },
    });
  }, [needRefresh, updateServiceWorker]);

  useEffect(() => {
    if (!offlineReady) return;
    notify.info(t('pwa.offlineReady'));
    setOfflineReady(false);
  }, [offlineReady, setOfflineReady]);

  return null;
}

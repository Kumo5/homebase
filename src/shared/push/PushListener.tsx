import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { t } from '@/shared/i18n';
import { OPEN_EVENT } from '@/shared/lib/backCloses';
import { whenSaved } from '@/shared/lib/unsaved';
import { useData } from '@/shared/sync/DataProvider';
import { notify } from '@/shared/ui/notify';
import { refreshPush } from './push';

/** Angetippte Meldung, während die App schon offen ist (public/push-sw.js), und das Erneuern beim Start */
export function PushListener() {
  const { userId } = useData();
  const navigate = useNavigate();

  useEffect(() => {
    void refreshPush(userId);
    const onReturn = () => void (document.visibilityState === 'visible' && refreshPush(userId, true));
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [userId]);

  useEffect(() => {
    const worker = navigator.serviceWorker as ServiceWorkerContainer | undefined;
    const open = (path: string) => {
      if (!whenSaved(() => void navigate(path))) notify.important(t('push.saveFirst'));
    };
    const onOutside = (event: Event) => open((event as CustomEvent<string>).detail);
    const onMessage = ({ data }: MessageEvent) => {
      if (data?.type !== 'homebase-open' || typeof data.url !== 'string') return;
      open(new URL(data.url, window.location.href).hash.slice(1) || '/');
    };
    worker?.addEventListener('message', onMessage);
    window.addEventListener(OPEN_EVENT, onOutside);
    return () => {
      worker?.removeEventListener('message', onMessage);
      window.removeEventListener(OPEN_EVENT, onOutside);
    };
  }, [navigate]);
  return null;
}

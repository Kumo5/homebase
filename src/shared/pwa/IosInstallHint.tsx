import { useState } from 'react';
import { Share } from 'lucide-react';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { isAppleMobile, isStandalone } from './platform';

const DISMISSED_KEY = 'homebase.iosHintDismissed';

function shouldShow(): boolean {
  try {
    if (localStorage.getItem(DISMISSED_KEY) === '1') return false;
  } catch {
    // ohne Speicher trotzdem anzeigen
  }
  return isAppleMobile(navigator.userAgent, navigator.maxTouchPoints) && !isStandalone();
}

/**
 * Hinweis nur auf iPhone/iPad im Browser (nicht installiert): Safari kann lokale Daten nicht installierter
 * Web-Apps nach längerer Nichtnutzung löschen. Installiert passiert das nicht.
 */
export function IosInstallHint() {
  const [visible, setVisible] = useState(shouldShow);
  if (!visible) return null;

  function dismiss() {
    try {
      localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // egal
    }
    setVisible(false);
  }

  return (
    <div
      role="note"
      className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+84px)] z-50 mx-auto flex max-w-md flex-col gap-3 rounded-xl border border-border bg-popover p-4 shadow-float md:bottom-6"
    >
      <div className="flex gap-3">
        <Share className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
        <div>
          <p className="font-semibold">{t('pwa.ios.title')}</p>
          <p className="text-[15px] text-muted-foreground">{t('pwa.ios.text')}</p>
        </div>
      </div>
      <Button variant="secondary" onClick={dismiss} className="self-end">
        {t('pwa.ios.dismiss')}
      </Button>
    </div>
  );
}

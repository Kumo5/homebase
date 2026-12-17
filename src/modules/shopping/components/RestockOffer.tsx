import { Refrigerator } from 'lucide-react';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';

/**
 * Angebot nach „Einkauf abschließen“ (Phase 4b): Gekauftes in den Vorrat legen? Nur ein Angebot, nichts geschieht
 * ohne „Auswählen“. Verschwindet mit „Nein danke“, beim Rückgängigmachen des Abschließens und beim Verlassen der Seite.
 */
export function RestockOffer({ count, onChoose, onDismiss }: { count: number; onChoose: () => void; onDismiss: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-card px-4 py-3">
      <Refrigerator aria-hidden className="size-5 shrink-0 text-mod-pantry" />
      <p role="status" className="min-w-0 flex-1 basis-44 font-medium">
        {count === 1 ? t('shopping.restockOffer.one') : t('shopping.restockOffer.many', { count })}
      </p>
      <div className="ml-auto flex gap-2">
        <Button variant="ghost" onClick={onDismiss}>
          {t('shopping.restockOffer.dismiss')}
        </Button>
        <Button onClick={onChoose}>{t('shopping.restockOffer.choose')}</Button>
      </div>
    </div>
  );
}

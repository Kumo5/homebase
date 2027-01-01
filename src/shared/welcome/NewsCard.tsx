import { Sparkles } from 'lucide-react';
import { LOCALE, t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { useIsApp } from '@/shared/lib/useMediaQuery';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { Button } from '@/shared/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { unreadEdition } from './news';
import { NewsList } from './NewsList';
import { useEditions } from './useNews';

/** Karte auf der Startseite nach einem Update mit etwas Spürbarem. Verschwindet auf allen Geräten, sobald sie angesehen oder ausgeblendet ist. */
export function NewsCard() {
  const isApp = useIsApp();
  const { layout, change } = useLayout();
  const editions = useEditions();
  const sheet = useHistoryOverlay('home-news');
  const unread = unreadEdition(editions, layout);
  return (
    <>
      {unread ? (
        <section aria-label={t('news.card.title')} className="mb-5 flex gap-3 rounded-xl border border-border bg-card px-4 pt-3.5 pb-2">
          <Sparkles aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">{t('news.card.title')}</h2>
            <p className="text-sm text-muted-foreground">{new Intl.ListFormat(LOCALE).format(unread.points.map((p) => t(p.title)))}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button onClick={sheet.show}>{t('news.open')}</Button>
              <Button variant="ghost" className="text-muted-foreground" onClick={() => change(() => ({ newsSeen: unread.id }))}>
                {t('news.card.hide')}
              </Button>
            </div>
          </div>
        </section>
      ) : null}
      <Sheet ownStep open={sheet.open} onOpenChange={(open) => !open && sheet.hide()}>
        <SheetContent
          side={isApp ? 'bottom' : 'right'}
          className="max-h-[88dvh] gap-0 data-[side=bottom]:mx-auto data-[side=bottom]:max-w-lg data-[side=right]:max-h-none data-[side=right]:sm:max-w-md"
        >
          <SheetHeader className="pr-14">
            <SheetTitle>{t('news.title')}</SheetTitle>
            <SheetDescription className="sr-only">{t('news.title')}</SheetDescription>
          </SheetHeader>
          <div className="overflow-y-auto overscroll-contain px-4 pb-5">
            <NewsList editions={editions.slice(0, 1)} />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

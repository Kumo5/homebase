import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { LOCALE, t } from '@/shared/i18n';
import { toDate } from '@/shared/lib/days';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { Button } from '@/shared/ui/button';
import { Switch } from '@/shared/ui/switch';
import { EDITIONS, type NewsEdition } from './news';

/** „1. Januar 2027“ */
export const editionDay = (id: string) => new Intl.DateTimeFormat(LOCALE, { dateStyle: 'long' }).format(toDate(id));

/** Inhalt des Blatts „Was ist neu“, auf der Startseite und in den Einstellungen. Ansehen heißt gelesen. */
export function NewsList({ editions, dated }: { editions: readonly NewsEdition[]; dated?: boolean }) {
  const navigate = useNavigate();
  const { layout, change } = useLayout();
  const newest = EDITIONS[0]!.id;
  const unread = layout.newsSeen < newest;
  useEffect(() => {
    if (unread) change(() => ({ newsSeen: newest }));
  }, [unread, newest, change]);

  return (
    <div className="flex flex-col gap-6">
      {editions.length ? null : <p className="text-muted-foreground">{t('news.none')}</p>}
      {editions.map((edition) => (
        <section key={edition.id} aria-label={editionDay(edition.id)}>
          {dated ? <h3 className="text-sm font-semibold text-muted-foreground">{editionDay(edition.id)}</h3> : null}
          <ul className="divide-y divide-border">
            {edition.points.map(({ key, icon: Icon, title, text, action }) => (
              <li key={key} className="flex gap-3.5 py-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Icon aria-hidden className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <h4 className="font-semibold">{t(title)}</h4>
                  <p className="text-sm text-muted-foreground">{t(text)}</p>
                  {/* An die Stelle des Blatts, damit Zurück nicht noch einmal hierher führt */}
                  <Button
                    variant="link"
                    className="mt-1 h-11 px-0"
                    onClick={() => void navigate(action.to, { replace: true, state: action.overlay ? { overlay: action.overlay } : null })}
                  >
                    {t(action.label)}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <label className="flex min-h-14 items-center gap-3 border-t border-border pt-2">
        <span className="min-w-0 flex-1 font-medium">{t('news.hint')}</span>
        <Switch checked={layout.newsHint} onCheckedChange={(on) => change(() => ({ newsHint: on }))} />
      </label>
    </div>
  );
}

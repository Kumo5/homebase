import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

/**
 * Seitentitel mit Aktionen rechts. Passt ein langer Titel (z. B. ein selbst gewählter Listenname) nicht neben die Aktionen, rutschen die
 * Aktionen in eine eigene Zeile darunter; überlange Wörter werden umbrochen statt die Seite zu verbreitern.
 *
 * Auf Handy und iPad steht der Titel neben dem Haus-Symbol, das über der Seite liegt (AppShell); den Platz hält `page-top` frei. `notFirst` nur, wenn
 * über dem Kopf schon etwas steht (Zurück-Knopf, Auswahl): Dann beginnt der Titel ganz links.
 */
export function PageHeader({
  title,
  actions,
  notFirst = false,
  topActions = false,
}: {
  title: string;
  actions?: ReactNode;
  notFirst?: boolean;
  /** Aktionen immer oben, auch neben einem mehrzeiligen Titel */
  topActions?: boolean;
}) {
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-4 gap-y-3 pb-6', !notFirst && 'page-top')}>
      <div className={cn('min-w-0 max-w-full', !notFirst && 'app:py-1.5')}>
        <h1 className="text-[26px] leading-tight font-bold tracking-[-0.015em] [overflow-wrap:anywhere]">{title}</h1>
      </div>
      {actions ? <div className={cn('ml-auto flex shrink-0 gap-2', topActions && 'self-start')}>{actions}</div> : null}
    </header>
  );
}

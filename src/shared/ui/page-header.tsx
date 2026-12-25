import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';

/**
 * Seitentitel mit optionaler Zeile darüber (z. B. Datum, später Sync-Status) und Aktionen rechts.
 * Passt ein langer Titel (z. B. ein selbst gewählter Listenname) nicht neben die Aktionen, rutschen die
 * Aktionen in eine eigene Zeile darunter; überlange Wörter werden umbrochen statt die Seite zu verbreitern.
 *
 * Auf dem Handy liegt oben rechts das Sync-Symbol über der Seite (AppShell). Der Kopf hält ihm deshalb von sich aus
 * den Platz frei (Regel in docs/DESIGN.md). `notFirst` nur, wenn über dem Kopf schon etwas steht (Zurück-Knopf,
 * Listen-Auswahl): Dann liegt das Symbol höher und der Platz darf genutzt werden.
 */
export function PageHeader({
  title,
  kicker,
  actions,
  notFirst = false,
  topActions = false,
}: {
  title: string;
  kicker?: ReactNode;
  actions?: ReactNode;
  notFirst?: boolean;
  /**
   * Aktionen oben, auf dem Handy auf einer Höhe mit dem Sync-Symbol. Mit `kicker` (Startseite) stehen sie fest in dessen
   * Zeile und der Titel darunter über die ganze Breite: Wie lang er auch ist, die Aktionen bleiben, wo sie sind.
   */
  topActions?: boolean;
}) {
  const heading = <h1 className="text-[26px] leading-tight font-bold tracking-[-0.015em] [overflow-wrap:anywhere]">{title}</h1>;
  if (topActions && kicker) {
    return (
      <header className="pb-5">
        <div className={cn('flex items-start justify-between gap-4', !notFirst && 'max-md:pr-10')}>
          <div className="min-w-0 pb-1 text-sm font-medium text-muted-foreground">{kicker}</div>
          <div className="flex shrink-0 gap-2 max-md:-mt-3">{actions}</div>
        </div>
        {heading}
      </header>
    );
  }
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-4 gap-y-3 pb-5', !notFirst && 'max-md:pr-10')}>
      <div className="min-w-0 max-w-full">
        {kicker ? <div className="pb-1 text-sm font-medium text-muted-foreground">{kicker}</div> : null}
        {heading}
      </div>
      {actions ? (
        <div className={cn('ml-auto flex shrink-0 gap-2', topActions && 'self-start max-md:-mt-3')}>{actions}</div>
      ) : null}
    </header>
  );
}

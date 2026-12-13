import type { ReactNode } from 'react';

/**
 * Seitentitel mit optionaler Zeile darüber (z. B. Datum, später Sync-Status) und Aktionen rechts.
 * Passt ein langer Titel (z. B. ein selbst gewählter Listenname) nicht neben die Aktionen, rutschen die
 * Aktionen in eine eigene Zeile darunter; überlange Wörter werden umbrochen statt die Seite zu verbreitern.
 */
export function PageHeader({ title, kicker, actions }: { title: string; kicker?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3 pb-5">
      <div className="min-w-0 max-w-full">
        {kicker ? <div className="pb-1 text-sm font-medium text-muted-foreground">{kicker}</div> : null}
        <h1 className="text-[26px] leading-tight font-bold tracking-[-0.015em] [overflow-wrap:anywhere]">
          {title}
        </h1>
      </div>
      {actions ? <div className="ml-auto flex shrink-0 gap-2">{actions}</div> : null}
    </header>
  );
}

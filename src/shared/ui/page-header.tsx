import type { ReactNode } from 'react';

/** Seitentitel mit optionaler Zeile darüber (z. B. Datum, später Sync-Status) und Aktionen rechts. */
export function PageHeader({ title, kicker, actions }: { title: string; kicker?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-4 pb-5">
      <div className="min-w-0">
        {kicker ? <div className="pb-1 text-sm font-medium text-muted-foreground">{kicker}</div> : null}
        <h1 className="text-[26px] leading-tight font-bold tracking-[-0.015em]">{title}</h1>
      </div>
      {actions ? <div className="flex shrink-0 gap-2">{actions}</div> : null}
    </header>
  );
}

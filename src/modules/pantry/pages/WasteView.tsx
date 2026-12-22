import { useMemo } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import type { ItemRow } from '@/shared/catalog/tables';
import { t } from '@/shared/i18n';
import { formatShortDate } from '@/shared/i18n/format';
import { Button } from '@/shared/ui/button';
import { PageHeader } from '@/shared/ui/page-header';
import { useThrownAway, useToday } from '../data/hooks';
import { thrownAwayStats, type ThrownAwayView } from '../data/views';

function shortDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return formatShortDate(new Date(y!, m! - 1, d!));
}

/**
 * „Oft weggeworfen“ (Plan 4d): Artikel, die in den letzten 90 Tagen weggeworfen wurden, am häufigsten zuerst.
 * Nur zum Nachdenken, keine Bearbeitung; „Nachkaufen“ fehlt bewusst (wer wegwirft, kauft eher weniger).
 * Eigener Schritt im Verlauf (`?ansicht=weggeworfen`), wie „Lagerorte verwalten“.
 */
export function WasteView({ items, onBack }: { items: readonly ItemRow[]; onBack: () => void }) {
  const rows = useThrownAway();
  const today = useToday();
  const stats = useMemo(() => thrownAwayStats(rows ?? [], items, today), [rows, items, today]);

  return (
    <div className="max-w-2xl">
      <Button variant="ghost" className="-ml-3 mb-2 text-muted-foreground" onClick={onBack}>
        <ArrowLeft />
        {t('pantry.waste.back')}
      </Button>
      <PageHeader notFirst title={t('pantry.waste.title')} />
      <p className="mb-4 text-muted-foreground">{t('pantry.waste.hint')}</p>
      {rows === undefined ? null : stats.length ? (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {stats.map((row) => (
            <WasteRow key={row.itemId} row={row} />
          ))}
        </ul>
      ) : (
        <p className="rounded-xl bg-muted px-4 py-3 text-muted-foreground" role="status">
          {t('pantry.waste.empty')}
        </p>
      )}
    </div>
  );
}

function WasteRow({ row }: { row: ThrownAwayView }) {
  return (
    <li className="flex min-h-14 items-center gap-3 px-4 py-2">
      <Trash2 aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1">
        <span className="block break-words">{row.name}</span>
        <span className="block text-sm text-muted-foreground">
          {t('pantry.waste.count', { count: row.count, date: shortDate(row.last) })}
        </span>
      </span>
    </li>
  );
}

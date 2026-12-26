import { useEffect, useId, useState } from 'react';
import { formatQuantity } from '@/shared/catalog/units';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useLeaveUnsaved, useUnsaved } from '@/shared/lib/unsaved';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { notify } from '@/shared/ui/notify';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { useLocations, usePantrySetup } from '../data/hooks';
import { bookPurchases, knownPantryItemIds, lastLocationFor } from '../data/repository';
import type { LocationRow } from '../data/tables';
import { selectClass } from './MinimumFields';


/** Ein gekaufter Eintrag, wie der Einkauf ihn übergibt */
export type BoughtEntry = { entryId: string; itemId: string; name: string; quantity: number | null; unit: string | null };

type Row = BoughtEntry & { selected: boolean; locationId: string };

/**
 * Einbuchen nach dem Einkauf (Phase 4b, nur als Angebot): je gekauftem Artikel ein Häkchen und ein Lagerort.
 * Vorauswahl (Entscheidung D): angehakt nur, was schon einmal im Vorrat war oder einen Mindestbestand hat;
 * Lagerort = wo der Artikel zuletzt lag. Menge und Einheit kommen vom Einkaufseintrag.
 */
export function RestockSheet({ entries, onClose }: { entries: readonly BoughtEntry[] | null; onClose: () => void }) {
  return (
    <Sheet open={entries !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="bottom"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        {entries ? <RestockForm key={entries.map((e) => e.entryId).join('|')} entries={entries} onDone={onClose} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function RestockForm({ entries, onDone }: { entries: readonly BoughtEntry[]; onDone: () => void }) {
  const ready = usePantrySetup();
  const { db, userId, householdId } = useData();
  const locations = useLocations();
  const id = useId();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const leave = useLeaveUnsaved();
  useUnsaved(rows);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void (async () => {
      const known = await knownPantryItemIds(db, householdId);
      const next: Row[] = [];
      for (const e of entries) {
        next.push({ ...e, selected: known.has(e.itemId), locationId: (await lastLocationFor(db, householdId, e.itemId)) ?? '' });
      }
      if (!cancelled) setRows(next);
    })().catch((error: unknown) => reportError(error, 'Einbuchen vorbereiten'));
    return () => {
      cancelled = true;
    };
  }, [ready, db, householdId, entries]);

  const chosen = rows?.filter((r) => r.selected) ?? [];

  async function book() {
    if (!chosen.length) return;
    setBusy(true);
    try {
      // Die Posten sind danach im Vorrat zu sehen: keine Meldung
      await bookPurchases(
        db,
        { userId, householdId },
        chosen.map((r) => ({ itemId: r.itemId, quantity: r.quantity, unit: r.unit, locationId: r.locationId || null })),
      );
      onDone();
    } catch (error) {
      reportError(error, 'Einbuchen');
      notify.error(toUserMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 px-4 pb-4">
      <SheetHeader className="px-0 pb-0">
        <SheetTitle className="text-[19px] font-semibold">{t('pantry.restock.title')}</SheetTitle>
        <SheetDescription>{t('pantry.restock.text')}</SheetDescription>
      </SheetHeader>
      {!rows || !locations ? (
        <p className="text-muted-foreground">{t('pantry.preparing')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {rows.map((row, index) => (
            <RestockRow
              key={row.entryId}
              id={`${id}-${index}`}
              row={row}
              locations={locations}
              onChange={(next) => setRows((prev) => prev?.map((r) => (r.entryId === next.entryId ? next : r)) ?? null)}
            />
          ))}
        </ul>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={() => leave(onDone)}>
          {t('pantry.restock.skip')}
        </Button>
        <Button type="button" disabled={busy || !chosen.length} onClick={() => void book()}>
          {chosen.length === 1 ? t('pantry.restock.bookOne') : t('pantry.restock.bookMany', { count: chosen.length })}
        </Button>
      </div>
    </div>
  );
}

function RestockRow({
  id,
  row,
  locations,
  onChange,
}: {
  id: string;
  row: Row;
  locations: readonly LocationRow[];
  onChange: (row: Row) => void;
}) {
  const amount = formatQuantity(row.quantity, row.unit);
  return (
    <li className="flex flex-col gap-2 px-3 py-2">
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <Checkbox checked={row.selected} onCheckedChange={(v) => onChange({ ...row, selected: v === true })} />
        <span className="min-w-0 flex-1 break-words">{row.name}</span>
        {amount ? <span className="shrink-0 text-sm font-medium tabular-nums text-muted-foreground">{amount}</span> : null}
      </label>
      {row.selected ? (
        <select
          id={`${id}-location`}
          aria-label={t('pantry.restock.locationFor', { name: row.name })}
          value={row.locationId}
          onChange={(e) => onChange({ ...row, locationId: e.target.value })}
          className={selectClass}
        >
          <option value="">{t('pantry.location.none')}</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      ) : null}
    </li>
  );
}

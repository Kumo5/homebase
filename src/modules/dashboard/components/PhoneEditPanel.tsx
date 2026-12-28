import type { RefObject } from 'react';
import { Plus, RotateCcw } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { phoneSizes, type PhoneSize } from '@/shared/modules/layout';
import { StepButtons, StepChoice } from '@/shared/ui/arranging';
import { Button } from '@/shared/ui/button';
import { Switch } from '@/shared/ui/switch';
import type { Arrange } from '@/shared/ui/useArrange';
import type { PhoneItem } from './HomeCell';

/** Feld unten beim Bearbeiten auf Handy und iPad: ohne Auswahl die Einstellungen der ganzen Seite, sonst Größe und Platz des Angetippten */
export function PhoneEditPanel({
  away,
  arrange,
  chosen,
  size,
  onSize,
  roomy,
  choices,
  resetLabel,
  columns,
  onColumns,
  marks,
  onMarks,
  hiddenCount,
  canAdd,
  addRef,
  onAdd,
  onReset,
}: {
  /** Beim Ziehen macht es Platz */
  away: boolean;
  arrange: Arrange;
  chosen: PhoneItem | null;
  size: PhoneSize | null;
  onSize: (size: PhoneSize) => void;
  roomy: boolean;
  /** Zur Wahl stehende Spalten; leer = hier fest */
  choices: readonly number[];
  resetLabel: string;
  columns: number;
  onColumns: (columns: number) => void;
  marks: boolean;
  onMarks: (on: boolean) => void;
  hiddenCount: number;
  canAdd: boolean;
  addRef: RefObject<HTMLButtonElement | null>;
  onAdd: () => void;
  onReset: () => void;
}) {
  const sizes = chosen ? phoneSizes(chosen, roomy) : [];
  return (
    <div
      data-no-drag
      inert={away}
      className={cn(
        'fixed inset-x-0 bottom-0 z-30 mx-auto max-w-lg rounded-t-2xl border border-b-0 border-border bg-card px-4 pt-4 pb-[calc(env(safe-area-inset-bottom)+16px)] shadow-float transition-[translate] duration-200',
        away && 'translate-y-full',
      )}
    >
      {chosen && size ? (
        <div className="flex flex-col gap-4">
          <h2 className="font-semibold">{t(chosen.title)}</h2>
          {sizes.length > 1 ? (
            <StepChoice label={t('home.size', { name: t(chosen.title) })} options={sizes.map((value) => ({ value, text: t(`home.size.${value}`) }))} value={size} onChange={onSize} />
          ) : null}
          <StepButtons arrange={arrange} />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {choices.length ? (
            <div className="flex items-center gap-4">
              <span aria-hidden className="text-[15px] font-medium">
                {t('home.columns')}
              </span>
              <StepChoice label={t('home.columns')} className="flex-1" options={choices.map((n) => ({ value: n, text: String(n) }))} value={columns} onChange={onColumns} />
            </div>
          ) : null}
          <label className="flex min-h-11 cursor-pointer items-center gap-4">
            <span className="flex-1 text-[15px] font-medium">{t('home.marks')}</span>
            <Switch checked={marks} onCheckedChange={onMarks} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <Button ref={addRef} variant="outline" aria-haspopup="dialog" disabled={!canAdd} onClick={onAdd}>
              <Plus aria-hidden />
              {hiddenCount ? t('home.icons.addCount', { count: hiddenCount }) : t('home.icons.add')}
            </Button>
            <Button variant="outline" onClick={onReset}>
              <RotateCcw aria-hidden />
              {resetLabel}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

import type { ReactNode } from 'react';
import { Bold, Heading, List, ListChecks, Table, Underline, type LucideIcon } from 'lucide-react';
import { t, type TextKey } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import type { Format } from '../data/markdown';

const FORMATS: { format: Format; icon: LucideIcon; label: TextKey }[] = [
  { format: 'heading', icon: Heading, label: 'notes.format.heading' },
  { format: 'bold', icon: Bold, label: 'notes.format.bold' },
  { format: 'underline', icon: Underline, label: 'notes.format.underline' },
  { format: 'list', icon: List, label: 'notes.format.list' },
  { format: 'check', icon: ListChecks, label: 'notes.format.check' },
];

/** In einer Tabellenzelle geht nur Schrift */
const INLINE: Format[] = ['bold', 'underline'];

/**
 * Knöpfe über dem Text, bleiben beim Scrollen stehen. `active`: was an der Schreibstelle gerade gilt.
 * `onTable` fehlt im einfachen Textfeld; `tableBar` steht darunter, solange man in einer Tabelle schreibt.
 */
export function FormatBar({
  active,
  onFormat,
  onTable,
  tableBar,
}: {
  active?: Record<Format, boolean>;
  onFormat: (format: Format) => void;
  onTable?: () => void;
  tableBar?: ReactNode;
}) {
  const keepFocus = (e: { preventDefault(): void }) => e.preventDefault();
  return (
    <div className="sticky top-0 z-10 -mx-1 flex flex-col gap-1 bg-background px-1 py-1">
      <div role="toolbar" aria-label={t('notes.format.label')} className="flex gap-1">
        {FORMATS.map(({ format, icon: Icon, label }) => (
          <Button
            key={format}
            type="button"
            variant={active?.[format] ? 'default' : 'outline'}
            size="icon"
            aria-label={t(label)}
            title={t(label)}
            aria-pressed={active?.[format]}
            // Der Text behält den Fokus, sonst klappt am Handy die Tastatur zu
            onPointerDown={keepFocus}
            onMouseDown={keepFocus}
            disabled={Boolean(tableBar) && !INLINE.includes(format)}
            onClick={() => onFormat(format)}
          >
            <Icon />
          </Button>
        ))}
        {onTable ? (
          <Button
            type="button"
            variant={tableBar ? 'default' : 'outline'}
            size="icon"
            aria-label={t('notes.format.table')}
            title={t('notes.format.table')}
            aria-pressed={Boolean(tableBar)}
            onPointerDown={keepFocus}
            onMouseDown={keepFocus}
            onClick={onTable}
          >
            <Table />
          </Button>
        ) : null}
      </div>
      {tableBar}
    </div>
  );
}

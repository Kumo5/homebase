import type { ReactNode } from 'react';
import { Bold, Camera, Heading, ImageIcon, Link, List, ListChecks, Mic, PenLine, Plus, Table, Underline, type LucideIcon } from 'lucide-react';
import { t, type TextKey } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';
import type { Format } from '../data/markdown';

const FORMATS: { format: Format; icon: LucideIcon; label: TextKey }[] = [
  { format: 'heading', icon: Heading, label: 'notes.format.heading' },
  { format: 'bold', icon: Bold, label: 'notes.format.bold' },
  { format: 'underline', icon: Underline, label: 'notes.format.underline' },
  { format: 'list', icon: List, label: 'notes.format.list' },
  { format: 'check', icon: ListChecks, label: 'notes.format.check' },
];

export type Insert = 'drawing' | 'camera' | 'gallery' | 'audio' | 'table';
const INSERTS: { insert: Insert; icon: LucideIcon; label: TextKey }[] = [
  { insert: 'drawing', icon: PenLine, label: 'notes.drawing' },
  { insert: 'camera', icon: Camera, label: 'files.take' },
  { insert: 'gallery', icon: ImageIcon, label: 'files.choose' },
  { insert: 'audio', icon: Mic, label: 'notes.audio' },
  { insert: 'table', icon: Table, label: 'notes.format.table' },
];

/** In einer Tabellenzelle geht nur Schrift */
const INLINE: Format[] = ['bold', 'underline'];

/**
 * Knöpfe über dem Text, bleiben beim Scrollen stehen. `active`: was an der Schreibstelle gerade gilt.
 * `onLink` und `onInsert` fehlen im einfachen Textfeld; `tableBar` und `linkBar` stehen darunter, solange man in einer Tabelle oder einem Link schreibt.
 */
export function FormatBar({
  active,
  onFormat,
  onLink,
  onInsert,
  busy,
  tableBar,
  linkBar,
}: {
  active?: Record<Format, boolean> & { code: boolean };
  onFormat: (format: Format) => void;
  onLink?: () => void;
  onInsert?: (what: Insert) => void;
  /** Ein Foto wird gerade vorbereitet */
  busy?: boolean;
  tableBar?: ReactNode;
  linkBar?: ReactNode;
}) {
  const keepFocus = (e: { preventDefault(): void }) => e.preventDefault();
  return (
    <div className="sticky top-0 z-10 -mx-1 flex flex-col gap-1 bg-background px-1 py-1">
      <div role="toolbar" aria-label={t('notes.format.label')} className="flex flex-wrap gap-0.5 sm:gap-1">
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
        {onLink ? (
          <Button
            type="button"
            variant={linkBar ? 'default' : 'outline'}
            size="icon"
            aria-label={t('notes.link')}
            title={t('notes.link')}
            aria-pressed={Boolean(linkBar)}
            onPointerDown={keepFocus}
            onMouseDown={keepFocus}
            disabled={active?.code}
            onClick={onLink}
          >
            <Link />
          </Button>
        ) : null}
        {onInsert ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" size="icon" aria-label={t('notes.format.more')} title={t('notes.format.more')} disabled={busy}>
                <Plus />
              </Button>
            </DropdownMenuTrigger>
            {/* Der Fokus gehört danach dem Text oder dem Fenster, das aufgeht */}
            <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
              {INSERTS.map(({ insert, icon: Icon, label }) => (
                <DropdownMenuItem key={insert} onSelect={() => onInsert(insert)}>
                  <Icon aria-hidden />
                  {t(label)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {tableBar}
      {linkBar}
    </div>
  );
}

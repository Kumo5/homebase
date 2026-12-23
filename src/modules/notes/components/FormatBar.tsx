import { Bold, Heading, List, ListChecks, type LucideIcon } from 'lucide-react';
import { t, type TextKey } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import type { Format } from '../data/markdown';

const FORMATS: { format: Format; icon: LucideIcon; label: TextKey }[] = [
  { format: 'heading', icon: Heading, label: 'notes.format.heading' },
  { format: 'bold', icon: Bold, label: 'notes.format.bold' },
  { format: 'list', icon: List, label: 'notes.format.list' },
  { format: 'check', icon: ListChecks, label: 'notes.format.check' },
];

/** Knöpfe über dem Text, bleiben beim Scrollen stehen. `active`: was an der Schreibstelle gerade gilt */
export function FormatBar({ active, onFormat }: { active?: Record<Format, boolean>; onFormat: (format: Format) => void }) {
  return (
    <div role="toolbar" aria-label={t('notes.format.label')} className="sticky top-0 z-10 -mx-1 flex gap-1 bg-background px-1 py-1">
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
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormat(format)}
        >
          <Icon />
        </Button>
      ))}
    </div>
  );
}

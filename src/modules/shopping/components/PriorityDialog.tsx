import { useId, useState, type FormEvent } from 'react';
import { Check, Trash2 } from 'lucide-react';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';
import type { PriorityInput } from '../data/priorities';
import { PRIORITY_NAME_MAX, type PriorityColor, type PriorityRow } from '../data/tables';
import { colorClasses, PRIORITY_COLOR_CHOICES, PRIORITY_ICON_CHOICES } from './priorityStyle';

/** Dialog „Neue Priorität“ bzw. „Priorität bearbeiten“: Name, Farbe, Symbol, ggf. löschen („Normal“ nie) */
export function PriorityDialog({
  open,
  priority,
  canDelete,
  normalName,
  isDuplicate,
  onOpenChange,
  onSubmit,
  onDelete,
}: {
  open: boolean;
  /** null = neu anlegen */
  priority: PriorityRow | null;
  canDelete: boolean;
  normalName: string;
  isDuplicate: (name: string) => boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: PriorityInput) => Promise<void>;
  onDelete: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        {open ? (
          <PriorityForm
            key={priority?.id ?? 'neu'}
            priority={priority}
            canDelete={canDelete}
            normalName={normalName}
            isDuplicate={isDuplicate}
            onSubmit={onSubmit}
            onDelete={onDelete}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function PriorityForm({
  priority,
  canDelete,
  normalName,
  isDuplicate,
  onSubmit,
  onDelete,
}: {
  priority: PriorityRow | null;
  canDelete: boolean;
  normalName: string;
  isDuplicate: (name: string) => boolean;
  onSubmit: (input: PriorityInput) => Promise<void>;
  onDelete: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(priority?.name ?? '');
  const [color, setColor] = useState<PriorityColor>(priority?.color ?? 'orange');
  const [icon, setIcon] = useState<string | null>(priority?.icon ?? 'clock');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const tone = colorClasses(color);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError(t('validation.required'));
    if (isDuplicate(name)) return setError(t('shopping.priorities.duplicate'));
    setBusy(true);
    try {
      await onSubmit({ name, color, icon });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{priority ? t('shopping.priorities.editTitle') : t('shopping.priorities.new')}</DialogTitle>
      </DialogHeader>
      <FormField
        id={`${id}-name`}
        label={t('shopping.priorities.name')}
        placeholder={t('shopping.priorities.namePlaceholder')}
        value={name}
        maxLength={PRIORITY_NAME_MAX}
        autoComplete="off"
        error={error}
        onChange={(e) => {
          setName(e.target.value);
          setError(undefined);
        }}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 text-[15px] font-medium">{t('shopping.priorities.color')}</legend>
        <div className="flex flex-wrap gap-1">
          {PRIORITY_COLOR_CHOICES.map((choice) => {
            const active = color === choice.key;
            return (
              <button
                key={choice.key}
                type="button"
                aria-pressed={active}
                aria-label={t(choice.label)}
                title={t(choice.label)}
                onClick={() => setColor(choice.key)}
                className={cn(
                  'flex size-11 items-center justify-center rounded-full border-2 transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  active ? 'border-foreground' : 'border-transparent',
                )}
              >
                <span aria-hidden className={cn('flex size-7 items-center justify-center rounded-full text-on-accent', choice.swatch)}>
                  {active ? <Check className="size-4" strokeWidth={2.5} /> : null}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 text-[15px] font-medium">{t('shopping.priorities.icon')}</legend>
        <div className="grid grid-cols-5 gap-1">
          {PRIORITY_ICON_CHOICES.map(({ key, Icon, label }) => {
            const active = icon === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                aria-label={t(label)}
                title={t(label)}
                onClick={() => setIcon(key)}
                className={cn(
                  'flex size-11 items-center justify-center rounded-lg border transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  active ? cn('border-current', tone.soft, tone.text) : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon aria-hidden className="size-5" />
              </button>
            );
          })}
        </div>
      </fieldset>
      {priority && !canDelete ? (
        <p className="text-sm text-muted-foreground">{t('shopping.priorities.normalFixed', { name: normalName })}</p>
      ) : null}
      <DialogFooter className="gap-2 sm:justify-between">
        {priority && canDelete ? (
          <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
            <Trash2 />
            {t('shopping.priorities.delete')}
          </Button>
        ) : (
          <span className="hidden sm:block" />
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {t('common.cancel')}
            </Button>
          </DialogClose>
          <Button type="submit" disabled={busy}>
            {priority ? t('shopping.priorities.save') : t('shopping.priorities.create')}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

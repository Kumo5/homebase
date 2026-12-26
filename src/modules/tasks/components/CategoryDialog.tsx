import { useId, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { ColorPicker } from '@/shared/ui/color-picker';
import { colorClasses, type ColorName } from '@/shared/ui/colors';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';
import type { CategoryInput } from '../data/categories';
import { CATEGORY_NAME_MAX, type CategoryRow } from '../data/tables';
import { CATEGORY_ICON_CHOICES } from './categoryStyle';
import { tasksCheckbox } from './TaskItem';

/** Dialog „Neue Kategorie“ bzw. „Kategorie bearbeiten“: Name, Putzplan, Farbe, Symbol, löschen */
export function CategoryDialog({
  target,
  newIsArea,
  isDuplicate,
  onClose,
  onSubmit,
  onDelete,
}: {
  /** null = zu, 'neu' = anlegen */
  target: CategoryRow | 'neu' | null;
  /** Neues gehört zum Putzplan */
  newIsArea: boolean;
  isDuplicate: (name: string) => boolean;
  onClose: () => void;
  onSubmit: (input: CategoryInput) => Promise<void>;
  onDelete: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        {target ? (
          <CategoryForm
            key={target === 'neu' ? 'neu' : target.id}
            category={target === 'neu' ? null : target}
            newIsArea={newIsArea}
            isDuplicate={isDuplicate}
            onSubmit={onSubmit}
            onDelete={onDelete}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CategoryForm({
  category,
  newIsArea,
  isDuplicate,
  onSubmit,
  onDelete,
}: {
  category: CategoryRow | null;
  newIsArea: boolean;
  isDuplicate: (name: string) => boolean;
  onSubmit: (input: CategoryInput) => Promise<void>;
  onDelete: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(category?.name ?? '');
  const [color, setColor] = useState<ColorName>(category?.color ?? 'gruen');
  const [icon, setIcon] = useState<string | null>(category?.icon ?? 'tag');
  const [cleaning, setCleaning] = useState(category?.cleaning_area ?? newIsArea);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  useUnsaved({ name, color, icon, cleaning });
  const tone = colorClasses(color);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError(t('validation.required'));
    if (isDuplicate(name)) return setError(t('tasks.category.duplicate'));
    setBusy(true);
    try {
      await onSubmit({ name, color, icon, cleaning_area: cleaning });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{category ? t(cleaning ? 'tasks.area.editTitle' : 'tasks.category.editTitle') : t(cleaning ? 'tasks.area.new' : 'tasks.category.new')}</DialogTitle>
      </DialogHeader>
      <FormField
        id={`${id}-name`}
        label={t('tasks.category.name')}
        placeholder={t('tasks.category.namePlaceholder')}
        value={name}
        maxLength={CATEGORY_NAME_MAX}
        autoComplete="off"
        error={error}
        onChange={(e) => {
          setName(e.target.value);
          setError(undefined);
        }}
      />
      <div>
        <label className="flex min-h-11 cursor-pointer items-center gap-3">
          <Checkbox
            checked={cleaning}
            onCheckedChange={(v) => setCleaning(v === true)}
            aria-describedby={`${id}-cleaning-hint`}
            className={tasksCheckbox}
          />
          <span>{t('tasks.category.cleaning')}</span>
        </label>
        <p id={`${id}-cleaning-hint`} className="pl-9 text-sm text-muted-foreground">
          {t('tasks.category.cleaningHint')}
        </p>
      </div>
      <ColorPicker label={t('tasks.category.color')} value={color} onChange={setColor} />
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 text-[15px] font-medium">{t('tasks.category.icon')}</legend>
        <div className="grid grid-cols-5 gap-1 min-[400px]:grid-cols-6 sm:grid-cols-8">
          {CATEGORY_ICON_CHOICES.map(({ key, Icon, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={icon === key}
              aria-label={t(label)}
              title={t(label)}
              onClick={() => setIcon(key)}
              className={cn(
                'flex size-11 items-center justify-center rounded-lg border transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                icon === key
                  ? cn('border-current', tone.soft, tone.text)
                  : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon aria-hidden className="size-5" />
            </button>
          ))}
        </div>
      </fieldset>
      <DialogFooter className="gap-2 sm:justify-between">
        {category ? (
          <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
            <Trash2 />
            {t(category.cleaning_area ? 'tasks.area.delete' : 'tasks.category.delete')}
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
            {category ? t('tasks.save') : t(cleaning ? 'tasks.area.create' : 'tasks.category.create')}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

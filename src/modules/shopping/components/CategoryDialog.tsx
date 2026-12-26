import { useId, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { CATEGORY_ICON_CHOICES, categoryIcon } from '@/shared/catalog/icons';
import { CATEGORY_NAME_MAX } from '@/shared/catalog/repository';
import type { CategoryRow } from '@/shared/catalog/tables';
import { ImagePicker } from '@/shared/files/ImagePicker';
import type { ImageDraft } from '@/shared/files/types';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';

export type CategoryInput = { name: string; icon: string | null; image: ImageDraft };

/** Dialog „Neue Kategorie“ bzw. „Kategorie bearbeiten“: Name, Symbol aus Vorlagen, eigenes Bild, ggf. löschen */
export function CategoryDialog({
  open,
  category,
  canDelete,
  isDuplicate,
  onOpenChange,
  onSubmit,
  onDelete,
}: {
  open: boolean;
  /** null = neu anlegen */
  category: CategoryRow | null;
  canDelete: boolean;
  /** gibt es den Namen schon (bei einer anderen Kategorie)? */
  isDuplicate: (name: string) => boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (input: CategoryInput) => Promise<void>;
  onDelete: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto">
        {open ? (
          <CategoryForm
            key={category?.id ?? 'neu'}
            category={category}
            canDelete={canDelete}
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
  canDelete,
  isDuplicate,
  onSubmit,
  onDelete,
}: {
  category: CategoryRow | null;
  canDelete: boolean;
  isDuplicate: (name: string) => boolean;
  onSubmit: (input: CategoryInput) => Promise<void>;
  onDelete: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(category?.name ?? '');
  const [icon, setIcon] = useState<string | null>(category?.icon ?? 'tag');
  const [image, setImage] = useState<ImageDraft>({ kind: 'keep' });
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  useUnsaved({ name, icon, image });

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError(t('validation.required'));
      return;
    }
    if (isDuplicate(name)) {
      setError(t('shopping.categories.duplicate'));
      return;
    }
    setBusy(true);
    try {
      await onSubmit({ name, icon, image });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{category ? t('shopping.categories.editTitle') : t('shopping.categories.new')}</DialogTitle>
      </DialogHeader>
      <FormField
        id={`${id}-name`}
        label={t('shopping.categories.name')}
        placeholder={t('shopping.categories.namePlaceholder')}
        value={name}
        maxLength={CATEGORY_NAME_MAX}
        autoComplete="off"
        error={error}
        onChange={(e) => {
          setName(e.target.value);
          setError(undefined);
        }}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-2 text-[15px] font-medium">{t('shopping.categories.icon')}</legend>
        <div className="grid grid-cols-5 gap-1 min-[400px]:grid-cols-6 sm:grid-cols-8">
          {CATEGORY_ICON_CHOICES.map(({ key, Icon, label }) => {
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
                  active
                    ? 'border-mod-shopping bg-mod-shopping/12 text-mod-shopping'
                    : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <Icon aria-hidden className="size-5" />
              </button>
            );
          })}
        </div>
      </fieldset>
      <ImagePicker
        id={`${id}-image`}
        currentPath={category?.image_path ?? null}
        draft={image}
        onChange={setImage}
        hint={t('files.categoryHint')}
        fallback={<SelectedIcon icon={icon} />}
      />
      {category && !canDelete ? <p className="text-sm text-muted-foreground">{t('shopping.categories.otherFixed')}</p> : null}
      <DialogFooter className="gap-2 sm:justify-between">
        {category && canDelete ? (
          <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
            <Trash2 />
            {t('shopping.categories.delete')}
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
            {category ? t('shopping.categories.save') : t('shopping.categories.create')}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

/** Vorschau ohne Bild: das gewählte Symbol */
function SelectedIcon({ icon }: { icon: string | null }) {
  const Icon = categoryIcon(icon);
  return <Icon aria-hidden className="size-8 text-mod-shopping" />;
}

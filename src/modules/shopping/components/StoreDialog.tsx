import { useId, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { STORE_NAME_MAX } from '@/shared/catalog/manage';
import type { StoreRow } from '@/shared/catalog/tables';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';

/** Dialog „Neues Geschäft“ bzw. „Geschäft bearbeiten“: Name, ggf. löschen */
export function StoreDialog({
  open,
  store,
  isDuplicate,
  onOpenChange,
  onSubmit,
  onDelete,
}: {
  open: boolean;
  /** null = neu anlegen */
  store: StoreRow | null;
  /** gibt es den Namen schon (bei einem anderen Geschäft)? */
  isDuplicate: (name: string) => boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string) => Promise<void>;
  onDelete: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open ? (
          <StoreForm key={store?.id ?? 'neu'} store={store} isDuplicate={isDuplicate} onSubmit={onSubmit} onDelete={onDelete} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function StoreForm({
  store,
  isDuplicate,
  onSubmit,
  onDelete,
}: {
  store: StoreRow | null;
  isDuplicate: (name: string) => boolean;
  onSubmit: (name: string) => Promise<void>;
  onDelete: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(store?.name ?? '');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  useUnsaved(name);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError(t('validation.required'));
    if (isDuplicate(name)) return setError(t('shopping.stores.duplicate'));
    setBusy(true);
    try {
      await onSubmit(name);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{store ? t('shopping.stores.editTitle') : t('shopping.stores.new')}</DialogTitle>
      </DialogHeader>
      <FormField
        id={`${id}-name`}
        label={t('shopping.stores.name')}
        placeholder={t('shopping.stores.namePlaceholder')}
        value={name}
        maxLength={STORE_NAME_MAX}
        autoComplete="off"
        error={error}
        onChange={(e) => {
          setName(e.target.value);
          setError(undefined);
        }}
      />
      <DialogFooter className="gap-2 sm:justify-between">
        {store ? (
          <Button type="button" variant="ghost" className="text-destructive" onClick={onDelete}>
            <Trash2 />
            {t('shopping.stores.delete')}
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
            {store ? t('shopping.stores.save') : t('shopping.stores.create')}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

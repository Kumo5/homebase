import { useId, useState, type FormEvent } from 'react';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';
import { LIST_NAME_MAX } from '../data/tables';

/** Dialog „Neue Liste“ bzw. „Liste umbenennen“ */
export function ListNameDialog({
  open,
  mode,
  initialName = '',
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  mode: 'create' | 'rename';
  initialName?: string;
  onOpenChange: (open: boolean) => void;
  onSubmit: (name: string) => Promise<void>;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open ? <NameForm key={`${mode}-${initialName}`} mode={mode} initialName={initialName} onSubmit={onSubmit} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function NameForm({
  mode,
  initialName,
  onSubmit,
}: {
  mode: 'create' | 'rename';
  initialName: string;
  onSubmit: (name: string) => Promise<void>;
}) {
  const id = useId();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  useUnsaved(name);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError(t('validation.required'));
      return;
    }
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
        <DialogTitle>{mode === 'create' ? t('shopping.list.new') : t('shopping.list.rename')}</DialogTitle>
      </DialogHeader>
      <FormField
        id={`${id}-name`}
        label={t('shopping.list.name')}
        placeholder={t('shopping.list.namePlaceholder')}
        value={name}
        maxLength={LIST_NAME_MAX}
        autoFocus
        autoComplete="off"
        error={error}
        onChange={(e) => {
          setName(e.target.value);
          setError(undefined);
        }}
      />
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            {t('common.cancel')}
          </Button>
        </DialogClose>
        <Button type="submit" disabled={busy}>
          {mode === 'create' ? t('shopping.list.create') : t('shopping.list.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}

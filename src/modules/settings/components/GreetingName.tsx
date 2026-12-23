import { useId, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { UserRound } from 'lucide-react';
import { ownDisplayName } from '@/shared/household/households';
import { MEMBER_NAME_MAX } from '@/shared/household/invitations';
import { t } from '@/shared/i18n';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { FormField } from '@/shared/ui/form-field';
import { SettingsRow } from './SettingsGroup';

/** Name für die Begrüßung. Liegt im eigenen Profil, die anderen sehen ihn nicht. */
export function GreetingName() {
  const { db, userId, householdId } = useData();
  const { layout, change } = useLayout();
  const displayName = useLiveQuery(() => ownDisplayName(db, householdId, userId), [db, householdId, userId]);
  const [open, setOpen] = useState(false);
  return (
    <>
      <SettingsRow
        icon={UserRound}
        title={t('settings.name')}
        text={layout.name ?? displayName ?? t('settings.name.none')}
        end={
          <Button variant="outline" aria-label={t('settings.name.changeLabel')} onClick={() => setOpen(true)}>
            {t('settings.name.change')}
          </Button>
        }
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {open ? (
            <NameForm
              initial={layout.name ?? displayName ?? ''}
              onSubmit={(name) => {
                // Nur Geändertes speichern
                if (name !== (layout.name ?? displayName ?? '')) change(() => ({ name: name || null }));
                setOpen(false);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function NameForm({ initial, onSubmit }: { initial: string; onSubmit: (name: string) => void }) {
  const id = useId();
  const [name, setName] = useState(initial);
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit(name.trim());
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>{t('settings.name')}</DialogTitle>
        <DialogDescription>{t('settings.name.hint')}</DialogDescription>
      </DialogHeader>
      <FormField
        id={`${id}-name`}
        label={t('join.name')}
        hint={t('settings.name.empty')}
        value={name}
        maxLength={MEMBER_NAME_MAX}
        autoComplete="nickname"
        onChange={(e) => setName(e.target.value)}
      />
      <DialogFooter className="gap-2">
        <DialogClose asChild>
          <Button type="button" variant="outline">
            {t('common.cancel')}
          </Button>
        </DialogClose>
        <Button type="submit">{t('households.save')}</Button>
      </DialogFooter>
    </form>
  );
}

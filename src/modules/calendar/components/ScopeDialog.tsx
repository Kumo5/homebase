import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog';

/** Bei Serien: „nur diesen“ oder „alle“? */
export function ScopeDialog({
  action,
  title,
  onChoose,
  onClose,
}: {
  action: 'edit' | 'delete' | null;
  /** Titel des Termins */
  title: string;
  onChoose: (scope: 'one' | 'all') => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={action !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t(action === 'delete' ? 'calendar.scope.delete' : 'calendar.scope.edit')}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">{t('calendar.scope.text', { title })}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Button variant={action === 'delete' ? 'destructive' : 'default'} onClick={() => onChoose('one')}>
            {t('calendar.scope.one')}
          </Button>
          <Button variant={action === 'delete' ? 'destructive' : 'outline'} onClick={() => onChoose('all')}>
            {t('calendar.scope.all')}
          </Button>
          <DialogClose asChild>
            <Button variant="ghost">{t('common.cancel')}</Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

import { useRef } from 'react';
import { t } from '@/shared/i18n';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog';

/** Bei Serien: „nur diesen“ oder „alle“? */
export function ScopeDialog({
  onChoose,
  onClose,
  ...now
}: {
  action: 'edit' | 'delete' | 'move' | null;
  /** Titel des Termins */
  title: string;
  /** statt „… wiederholt sich.“ */
  text?: string;
  /** Die ganze Serie lässt sich so nicht ändern */
  onlyOne?: boolean;
  onChoose: (scope: 'one' | 'all') => void;
  onClose: () => void;
}) {
  // Beim Ausblenden bleibt der letzte Inhalt stehen
  const last = useRef(now);
  if (now.action) last.current = now;
  const { action, title, text, onlyOne } = last.current;
  const choose = (scope: 'one' | 'all') => now.action && onChoose(scope);
  return (
    <Dialog open={now.action !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t(`calendar.scope.${action ?? 'edit'}`)}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">{text ?? t('calendar.scope.text', { title })}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Button variant={action === 'delete' ? 'destructive' : 'default'} onClick={() => choose('one')}>
            {t('calendar.scope.one')}
          </Button>
          {onlyOne ? null : (
            <Button variant={action === 'delete' ? 'destructive' : 'outline'} onClick={() => choose('all')}>
              {t('calendar.scope.all')}
            </Button>
          )}
          <DialogClose asChild>
            <Button variant="ghost">{t('common.cancel')}</Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

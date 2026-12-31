import { useId, useState, type FormEvent } from 'react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { Label } from '@/shared/ui/label';
import { cleanAddress } from '@/shared/lib/links';

export type LinkForm = { from: number; to: number; href: string; text: string };

/** Link einfügen oder ändern. `start` = null: geschlossen */
export function LinkDialog({ start, onSave, onClose }: { start: LinkForm | null; onSave: (href: string, text: string) => void; onClose: () => void }) {
  return (
    <Dialog open={start !== null} onOpenChange={(open) => !open && onClose()}>
      {/* Der Fokus geht zurück in den Text, nicht auf den Knopf */}
      <DialogContent onCloseAutoFocus={(e) => e.preventDefault()}>{start ? <Fields start={start} onSave={onSave} /> : null}</DialogContent>
    </Dialog>
  );
}

function Fields({ start, onSave }: { start: LinkForm; onSave: (href: string, text: string) => void }) {
  const [address, setAddress] = useState(start.href);
  const [text, setText] = useState(start.text);
  const [wrong, setWrong] = useState(false);
  const id = useId();
  useUnsaved({ address, text });

  function submit(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    // Unverändert (etwa eine E-Mail-Adresse von früher): nur der Text ist neu
    const href = start.href && address === start.href ? start.href : cleanAddress(address);
    if (href) onSave(cleanAddress(href) ?? href, text.replace(/\s+/g, ' ').trim());
    else setWrong(true);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <DialogTitle>{t(start.href ? 'notes.link.change' : 'notes.link.add')}</DialogTitle>
      <DialogDescription className="sr-only">{t('notes.link.textHint')}</DialogDescription>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-address`} className="text-[15px]">
          {t('notes.link.address')}
        </Label>
        <input
          id={`${id}-address`}
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          autoFocus
          enterKeyHint="next"
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            setWrong(false);
          }}
          placeholder={t('notes.link.addressPlaceholder')}
          aria-invalid={wrong}
          aria-describedby={wrong ? `${id}-wrong` : undefined}
          className={selectClass}
        />
        {wrong ? (
          <p id={`${id}-wrong`} role="alert" className="text-sm font-medium text-destructive">
            {t('notes.link.invalid')}
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${id}-text`} className="text-[15px]">
          {t('notes.link.text')}
        </Label>
        <input id={`${id}-text`} value={text} onChange={(e) => setText(e.target.value)} maxLength={300} autoComplete="off" enterKeyHint="done" aria-describedby={`${id}-hint`} className={selectClass} />
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {t('notes.link.textHint')}
        </p>
      </div>
      <Button type="submit">{t(start.href ? 'notes.link.save' : 'notes.link.insert')}</Button>
    </form>
  );
}

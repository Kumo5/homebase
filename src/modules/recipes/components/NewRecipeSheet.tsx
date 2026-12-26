import { useId, useState } from 'react';
import { ClipboardPaste, History, PencilLine, type LucideIcon } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { Label } from '@/shared/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { draftFromText, type RecipeDraft } from '../data/draft';
import { parseRecipe } from '../data/parseRecipe';

type Props = {
  /** Titel eines angefangenen Rezepts, das noch nicht gespeichert ist; null = keins */
  unfinished: string | null;
  onContinue: () => void;
  /** null = leeres Rezept */
  onStart: (draft: RecipeDraft | null) => void;
};

/** „Neues Rezept“: aus kopiertem Text oder selbst schreiben */
export function NewRecipeSheet({ open, onClose, ...props }: Props & { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side="bottom"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        <Body {...props} />
      </SheetContent>
    </Sheet>
  );
}

function Body({ unfinished, onContinue, onStart }: Props) {
  const id = useId();
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState('');
  const [nothing, setNothing] = useState(false);
  useUnsaved(text);
  /** Wartet auf die Rückfrage: Ein neues Rezept würde das angefangene ersetzen */
  const [replacing, setReplacing] = useState<{ draft: RecipeDraft | null } | null>(null);
  const start = (draft: RecipeDraft | null) => (unfinished === null ? onStart(draft) : setReplacing({ draft }));
  const question = (
    <ConfirmDialog
      open={replacing !== null}
      onOpenChange={(open) => !open && setReplacing(null)}
      title={t('recipes.new.replace.title')}
      description={t('recipes.new.replace.text', { title: unfinished || t('recipes.new.untitled') })}
      confirmLabel={t('unsaved.discard')}
      destructive
      onConfirm={() => replacing && onStart(replacing.draft)}
    />
  );

  if (!pasting) {
    return (
      <>
        <SheetHeader>
          <SheetTitle>{t('recipes.new')}</SheetTitle>
          <SheetDescription>{t('recipes.new.hint')}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-2 px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          {unfinished !== null ? (
            <Choice icon={History} label={`${t('recipes.new.continue')}: ${unfinished || t('recipes.new.untitled')}`} hint={t('recipes.new.continueHint')} onClick={onContinue} />
          ) : null}
          <Choice icon={ClipboardPaste} label={t('recipes.new.paste')} hint={t('recipes.new.pasteHint')} onClick={() => setPasting(true)} />
          <Choice icon={PencilLine} label={t('recipes.new.write')} hint={t('recipes.new.writeHint')} onClick={() => start(null)} />
        </div>
        {question}
      </>
    );
  }

  function read() {
    const parsed = parseRecipe(text);
    if (!parsed.title && !parsed.ingredients.length) setNothing(true);
    else start(draftFromText(parsed));
  }

  return (
    <>
      <SheetHeader>
        <SheetTitle>{t('recipes.paste.title')}</SheetTitle>
        <SheetDescription>{t('recipes.paste.hint')}</SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-3 px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        <Label htmlFor={id} className="text-[15px]">
          {t('recipes.paste.label')}
        </Label>
        <textarea
          id={id}
          value={text}
          autoFocus
          onChange={(e) => {
            setText(e.target.value);
            setNothing(false);
          }}
          rows={10}
          maxLength={40000}
          aria-invalid={nothing || undefined}
          aria-describedby={nothing ? `${id}-error` : undefined}
          className="w-full resize-y rounded-lg border border-input bg-card px-3 py-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        {nothing ? (
          <p id={`${id}-error`} role="alert" className="text-sm font-medium text-destructive">
            {t('recipes.paste.nothing')}
          </p>
        ) : null}
        <Button size="lg" onClick={read}>
          {t('recipes.paste.read')}
        </Button>
      </div>
      {question}
    </>
  );
}

function Choice({ icon: Icon, label, hint, onClick }: { icon: LucideIcon; label: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-16 items-center gap-4 rounded-2xl border border-border bg-card px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <Icon aria-hidden className="size-6 shrink-0 text-mod-recipes" />
      <span className="min-w-0">
        <span className="block font-medium [overflow-wrap:anywhere]">{label}</span>
        <span className="block text-sm text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}

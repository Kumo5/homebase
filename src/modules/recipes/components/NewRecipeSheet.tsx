import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ClipboardPaste, History, Link2, PencilLine, type LucideIcon } from 'lucide-react';
import { toUserMessage } from '@/shared/errors/errors';
import { fetchRecipe } from '@/shared/household/fetchRecipe';
import { t } from '@/shared/i18n';
import { addressesIn, isYouTube } from '@/shared/lib/links';
import { useUnsaved } from '@/shared/lib/unsaved';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { draftFromPage, draftFromText, EMPTY_DRAFT, type RecipeDraft } from '../data/draft';
import { parseRecipe } from '../data/parseRecipe';
import { URL_MAX } from '../data/tables';
import { cleanUrl } from '../data/text';

type Props = {
  /** Aus einer anderen App geteilter Text */
  shared: string | null;
  /** Titel eines angefangenen Rezepts, das noch nicht gespeichert ist; null = keins */
  unfinished: string | null;
  onContinue: () => void;
  /** null = leeres Rezept */
  onStart: (draft: RecipeDraft | null) => void;
};

function BottomSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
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
        {children}
      </SheetContent>
    </Sheet>
  );
}

/** „Neues Rezept“: von einem Link, aus kopiertem Text oder selbst schreiben */
export function NewRecipeSheet({ open, onClose, ...props }: Props & { open: boolean; onClose: () => void }) {
  return (
    <BottomSheet open={open} onClose={onClose}>
      <Body {...props} />
    </BottomSheet>
  );
}

/** Kopierten Text in ein schon offenes Formular holen (neues Rezept mit Video-Link) */
export function PasteSheet({ open, onClose, onRead }: { open: boolean; onClose: () => void; onRead: (draft: RecipeDraft) => void }) {
  return (
    <BottomSheet open={open} onClose={onClose}>
      <PasteForm start="" onRead={onRead} />
    </BottomSheet>
  );
}

function Body({ shared, unfinished, onContinue, onStart }: Props) {
  // Geteiltes: Ein Link öffnet den Import ausgefüllt, anderer Text geht an „Aus Text einfügen“
  const [sharedLink] = useState(() => (shared ? (addressesIn(shared)[0]?.href ?? null) : null));
  const [mode, setMode] = useState<'choose' | 'link' | 'paste'>(sharedLink ? 'link' : shared ? 'paste' : 'choose');
  /** Der Link, von dem sich nichts holen ließ: Er wird die Quelle des eingefügten Textes */
  const [source, setSource] = useState('');
  /** Wartet auf die Rückfrage: Ein neues Rezept würde das angefangene ersetzen */
  const [replacing, setReplacing] = useState<{ draft: RecipeDraft | null } | null>(null);
  const start = (draft: RecipeDraft | null) => (unfinished === null ? onStart(draft) : setReplacing({ draft }));

  // Ein geteiltes YouTube-Video öffnet gleich das neue Rezept, dafür wird nichts abgerufen
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !sharedLink || !isYouTube(sharedLink)) return;
    started.current = true;
    start({ ...EMPTY_DRAFT, videoUrl: sharedLink });
  });

  return (
    <>
      {mode === 'link' ? (
        <LinkForm
          start={sharedLink ?? ''}
          onRead={start}
          onPaste={(link) => {
            setSource(link);
            setMode('paste');
          }}
        />
      ) : mode === 'paste' ? (
        <PasteForm start={sharedLink ? '' : (shared ?? '')} onRead={(draft) => start({ ...draft, sourceUrl: draft.sourceUrl || source })} />
      ) : (
        <>
          <SheetHeader>
            <SheetTitle>{t('recipes.new')}</SheetTitle>
            <SheetDescription>{t('recipes.new.hint')}</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-2 px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
            {unfinished !== null ? (
              <Choice icon={History} label={`${t('recipes.new.continue')}: ${unfinished || t('recipes.new.untitled')}`} hint={t('recipes.new.continueHint')} onClick={onContinue} />
            ) : null}
            <Choice icon={Link2} label={t('recipes.new.link')} hint={t('recipes.new.linkHint')} onClick={() => setMode('link')} />
            <Choice icon={ClipboardPaste} label={t('recipes.new.paste')} hint={t('recipes.new.pasteHint')} onClick={() => setMode('paste')} />
            <Choice icon={PencilLine} label={t('recipes.new.write')} hint={t('recipes.new.writeHint')} onClick={() => start(null)} />
          </div>
        </>
      )}
      <ConfirmDialog
        open={replacing !== null}
        onOpenChange={(open) => !open && setReplacing(null)}
        title={t('recipes.new.replace.title')}
        description={t('recipes.new.replace.text', { title: unfinished || t('recipes.new.untitled') })}
        confirmLabel={t('unsaved.discard')}
        destructive
        onConfirm={() => replacing && onStart(replacing.draft)}
      />
    </>
  );
}

/** Geholt wird erst mit dem Knopf, nie von selbst: Der Link kann von einer anderen App stammen */
function LinkForm({ start, onRead, onPaste }: { start: string; onRead: (draft: RecipeDraft) => void; onPaste: (link: string) => void }) {
  const { householdId } = useData();
  const id = useId();
  const [link, setLink] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useUnsaved(link);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const url = cleanUrl(link);
  const video = url !== null && isYouTube(url);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!url) return setError(t('recipes.link.error.link'));
    if (video) return onRead({ ...EMPTY_DRAFT, videoUrl: url });
    setBusy(true);
    setError(null);
    try {
      const page = await fetchRecipe(householdId, url);
      if (open.current) onRead(draftFromPage(page, url));
    } catch (e) {
      setFailed(true);
      setError(toUserMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SheetHeader>
        <SheetTitle>{t('recipes.link.title')}</SheetTitle>
        <SheetDescription>{t(video ? 'recipes.link.video' : 'recipes.link.hint')}</SheetDescription>
      </SheetHeader>
      <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4 px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        <FormField
          id={id}
          label={t('recipes.link.label')}
          type="url"
          inputMode="url"
          value={link}
          maxLength={URL_MAX}
          autoComplete="off"
          autoFocus={!start}
          readOnly={busy}
          onChange={(event) => {
            setLink(event.target.value);
            setError(null);
            setFailed(false);
          }}
          error={error ?? undefined}
        />
        <span className="sr-only" role="alert">
          {error}
        </span>
        <Button type="submit" size="lg" disabled={busy} variant={failed ? 'outline' : 'default'}>
          {t(busy ? 'recipes.link.fetching' : video ? 'recipes.link.next' : 'recipes.link.fetch')}
        </Button>
        {failed && url ? (
          <div className="flex flex-col gap-3">
            <p className="text-[15px] text-muted-foreground">{t('recipes.link.pasteInstead')}</p>
            <Button type="button" size="lg" onClick={() => onPaste(url)}>
              <ClipboardPaste aria-hidden />
              {t('recipes.new.paste')}
            </Button>
          </div>
        ) : null}
      </form>
    </>
  );
}

function PasteForm({ start, onRead }: { start: string; onRead: (draft: RecipeDraft) => void }) {
  const id = useId();
  const [text, setText] = useState(start);
  const [nothing, setNothing] = useState(false);
  useUnsaved(text);

  function read() {
    const parsed = parseRecipe(text);
    if (!parsed.title && !parsed.ingredients.length) setNothing(true);
    else onRead(draftFromText(parsed));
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

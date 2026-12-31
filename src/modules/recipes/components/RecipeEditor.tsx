import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ClipboardPaste, UtensilsCrossed } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { ImagePicker } from '@/shared/files/ImagePicker';
import { showImageToast } from '@/shared/files/imageToast';
import { applyImageDraft } from '@/shared/files/store';
import type { ImageDraft } from '@/shared/files/types';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { FormField } from '@/shared/ui/form-field';
import { Label } from '@/shared/ui/label';
import { PageHeader } from '@/shared/ui/page-header';
import { draftErrors, draftFromRecipe, draftKey, EMPTY_DRAFT, inputFrom, keepDraft, keptDraft, type RecipeDraft } from '../data/draft';
import { showError } from '../data/hooks';
import type { Kitchen } from '../data/kitchen';
import { saveRecipe } from '../data/repository';
import { INSTRUCTIONS_MAX, TITLE_MAX, URL_MAX, type RecipeRow } from '../data/tables';
import { IngredientEditor } from './IngredientEditor';
import { PasteSheet } from './NewRecipeSheet';

const KEEP: ImageDraft = { kind: 'keep' };

/** Rezept schreiben oder ändern. Gespeichert wird erst mit „Rezept speichern“; Öffnen allein ändert nichts. */
export function RecipeEditor({
  id,
  recipe,
  kitchen,
  onDone,
}: {
  id: string;
  /** null = neu */
  recipe: RecipeRow | null;
  kitchen: Kitchen;
  /** ID des gespeicherten Rezepts, null = abgebrochen */
  onDone: (savedId: string | null) => void;
}) {
  const { db, userId, householdId } = useData();
  const ctx = { userId, householdId };
  const formId = useId();
  /** Schon gespeichert, auch wenn nur noch das Foto fehlt */
  const [exists, setExists] = useState(recipe !== null);
  /** Weicht nur ab, wenn die ID eines neuen Rezepts schon vergeben war */
  const [savedId, setSavedId] = useState(id);
  const key = draftKey(ctx, exists ? savedId : null);
  // Löscht jemand anders das Rezept, während es hier offen ist, gilt der letzte bekannte Stand
  // Unter der Adresse kann auch ein fremdes Rezept stehen (zweiter Tab), dann zählt es hier nicht
  const own = exists && savedId === id ? recipe : null;
  const known = useRef(own);
  if (own) known.current = own;
  const current = () => (exists && known.current ? draftFromRecipe(known.current, kitchen) : EMPTY_DRAFT);
  const [kept] = useState(() => keptDraft(key));
  // Der Stand beim Öffnen, bei einem wiedergefundenen Entwurf der von damals: Ein Abgleich im Hintergrund ändert das Formular nicht
  const [start, setStart] = useState<RecipeDraft>(() => kept?.start ?? current());
  const [draft, setDraft] = useState<RecipeDraft>(kept?.draft ?? start);
  const [image, setImage] = useState<ImageDraft>(kept?.image ?? KEEP);
  const [restored, setRestored] = useState(Boolean(kept && !kept.fresh));
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [pasting, setPasting] = useState(false);

  const items = [...kitchen.items.values()];
  const errors = checked ? draftErrors(draft, items) : {};
  const patch = (values: Partial<RecipeDraft>) => setDraft((prev) => ({ ...prev, ...values }));
  const dirty = image.kind !== 'keep' || JSON.stringify(draft) !== JSON.stringify(start);

  // Zurück-Taste mitten im Schreiben: Der Entwurf wartet, bis man wiederkommt
  const latest = useRef({ key, start, draft, image, dirty });
  latest.current = { key, start, draft, image, dirty };
  const finished = useRef(false);
  useEffect(() => {
    return () => {
      const { key, start, draft, image, dirty } = latest.current;
      keepDraft(key, dirty && !finished.current ? { draft, image, start } : null);
    };
  }, []);

  // Tab schließen oder neu laden: Der Browser fragt nach
  useEffect(() => {
    if (!dirty) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  function finish(done: string | null) {
    finished.current = true;
    onDone(done);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const found = draftErrors(draft, items);
    setChecked(true);
    const first = (['title', 'servings', 'minutes', 'sourceUrl', 'videoUrl'] as const).find((name) => found[name]);
    if (first) document.getElementById(`${formId}-${first}`)?.focus();
    if (Object.keys(found).length) return;
    setBusy(true);
    try {
      const { id: rowId, ingredientIds } = await saveRecipe(db, ctx, savedId, inputFrom(draft), exists ? inputFrom(start) : null);
      // Der Text ist gespeichert: Scheitert nur das Foto, bleibt das Formular mit der Meldung offen. Noch einmal speichern
      // baut dann darauf auf und legt nichts doppelt an.
      const saved = { ...draft, ingredients: draft.ingredients.map((i, index) => ({ ...i, id: ingredientIds[index] ?? i.id })) };
      keepDraft(key, null);
      setExists(true);
      setSavedId(rowId);
      setRestored(false);
      setStart(saved);
      setDraft(saved);
      const change = await applyImageDraft(db, { table: 'recipes', id: rowId, householdId, folder: 'rezepte' }, image);
      showImageToast(db, change, draft.title);
      finish(rowId);
    } catch (error) {
      showError(error, 'Rezept speichern');
      setBusy(false);
    }
  }

  const title = exists ? 'recipes.form.edit' : kept?.fresh ? 'recipes.form.check' : 'recipes.form.new';
  return (
    <form className="pc:max-w-3xl" noValidate onSubmit={(event) => void submit(event)}>
      <PageHeader title={t(title)} />
      <div className="flex flex-col gap-6">
        {restored ? (
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted px-4 py-3">
            <p className="flex-1 basis-48 text-muted-foreground">{t('recipes.form.kept')}</p>
            <Button
              type="button"
              variant="ghost"
              className="-mr-2"
              onClick={() => {
                const now = current();
                setStart(now);
                setDraft(now);
                setImage(KEEP);
                setRestored(false);
              }}
            >
              {t('recipes.form.keptDrop')}
            </Button>
          </div>
        ) : null}
        {!exists && !draft.ingredients.length && !draft.instructions ? (
          <Button type="button" variant="outline" className="self-start" onClick={() => setPasting(true)}>
            <ClipboardPaste aria-hidden />
            {t('recipes.new.paste')}
          </Button>
        ) : null}
        <FormField
          id={`${formId}-title`}
          label={t('recipes.form.title')}
          value={draft.title}
          maxLength={TITLE_MAX}
          autoComplete="off"
          onChange={(e) => patch({ title: e.target.value })}
          error={errors.title ? t('recipes.form.titleMissing') : undefined}
        />
        <div className="grid grid-cols-2 gap-3">
          <FormField
            id={`${formId}-servings`}
            label={t('recipes.form.servings')}
            inputMode="numeric"
            value={draft.servings}
            autoComplete="off"
            onChange={(e) => patch({ servings: e.target.value })}
            error={errors.servings ? t('recipes.form.servingsBroken') : undefined}
          />
          <FormField
            id={`${formId}-minutes`}
            label={t('recipes.form.minutes')}
            inputMode="numeric"
            value={draft.minutes}
            autoComplete="off"
            onChange={(e) => patch({ minutes: e.target.value })}
            error={errors.minutes ? t('recipes.form.minutesBroken') : undefined}
          />
        </div>

        <IngredientEditor ingredients={draft.ingredients} items={items} checked={checked} onChange={(ingredients) => patch({ ingredients })} />

        <div className="flex flex-col gap-2">
          <Label htmlFor={`${formId}-steps`} className="text-[15px]">
            {t('recipes.form.steps')}
          </Label>
          <textarea
            id={`${formId}-steps`}
            value={draft.instructions}
            rows={8}
            maxLength={INSTRUCTIONS_MAX}
            aria-describedby={`${formId}-steps-hint`}
            onChange={(e) => patch({ instructions: e.target.value })}
            className={cn(selectClass, 'h-auto min-h-40 resize-y py-2.5')}
          />
          <p id={`${formId}-steps-hint`} className="text-sm text-muted-foreground">
            {t('recipes.form.stepsHint')}
          </p>
        </div>

        <ImagePicker
          id={`${formId}-image`}
          currentPath={own?.image_path ?? null}
          draft={image}
          onChange={setImage}
          fallback={<UtensilsCrossed aria-hidden className="size-6" />}
        />
        <FormField
          id={`${formId}-tags`}
          label={t('recipes.form.tags')}
          hint={t('recipes.form.tagsHint')}
          value={draft.tags}
          autoComplete="off"
          onChange={(e) => patch({ tags: e.target.value })}
        />
        <FormField
          id={`${formId}-sourceUrl`}
          label={t('recipes.form.source')}
          type="url"
          inputMode="url"
          value={draft.sourceUrl}
          maxLength={URL_MAX}
          autoComplete="off"
          onChange={(e) => patch({ sourceUrl: e.target.value })}
          error={errors.sourceUrl ? t('recipes.form.sourceBroken') : undefined}
        />
        <FormField
          id={`${formId}-videoUrl`}
          label={t('recipes.form.video')}
          hint={t('recipes.form.videoHint')}
          type="url"
          inputMode="url"
          value={draft.videoUrl}
          maxLength={URL_MAX}
          autoComplete="off"
          onChange={(e) => patch({ videoUrl: e.target.value })}
          error={errors.videoUrl ? t('recipes.form.sourceBroken') : undefined}
        />

        {errors.ingredients ? (
          <p role="alert" className="font-medium text-destructive">
            {t(errors.ingredients === 'open' ? 'recipes.form.open' : 'recipes.form.broken')}
          </p>
        ) : null}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => (dirty ? setLeaving(true) : finish(null))}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={busy}>
            {t('recipes.form.save')}
          </Button>
        </div>
      </div>
      <PasteSheet
        open={pasting}
        onClose={() => setPasting(false)}
        onRead={(read) => {
          // Was schon im Formular steht, bleibt
          patch({ ...read, title: draft.title || read.title, servings: draft.servings !== EMPTY_DRAFT.servings ? draft.servings : read.servings || draft.servings, minutes: draft.minutes || read.minutes, sourceUrl: draft.sourceUrl || read.sourceUrl, videoUrl: draft.videoUrl, tags: draft.tags });
          setPasting(false);
        }}
      />
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title={t('recipes.form.leave.title')}
        description={t('recipes.form.leave.text')}
        confirmLabel={t('recipes.form.leave.confirm')}
        destructive
        onConfirm={() => finish(null)}
      />
    </form>
  );
}

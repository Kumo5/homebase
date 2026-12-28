import { useEffect, useId, useMemo, useState } from 'react';
import { Check, CircleHelp, Clock, CookingPot, ExternalLink, Info, Minus, Package, Pencil, Plus, ShoppingCart, Trash2, Users, X } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { ImageViewer } from '@/shared/files/ImageViewer';
import { useImage } from '@/shared/files/useImage';
import { t } from '@/shared/i18n';
import { useHistoryOverlay } from '@/shared/lib/useHistoryOverlay';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { notify } from '@/shared/ui/notify';
import { PageHeader } from '@/shared/ui/page-header';
import { inAddQueue, lastUsedListId } from '@/modules/shopping/api';
import { amountText } from '../data/amounts';
import { showError } from '../data/hooks';
import { viewRecipe, type ItemCheck, type Kitchen } from '../data/kitchen';
import { endMeal, mealOf, shopRecipe, undoEndMeal, undoShopRecipe } from '../data/repository';
import { SERVINGS_MAX, type RecipeRow } from '../data/tables';
import { cleanUrl, stepsOf } from '../data/text';
import { ingredientCount, reason, servingsText } from './describe';
import { IngredientInfo } from './IngredientInfo';

const stepButton =
  'flex size-11 shrink-0 items-center justify-center rounded-lg border border-input bg-card transition-colors hover:bg-muted disabled:opacity-50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/** Ein Rezept lesen, für andere Portionen rechnen und Fehlendes auf die Einkaufsliste setzen. Ansehen speichert nichts. */
export function RecipeDetail({
  recipe,
  kitchen,
  today,
  notFirst,
  onEdit,
  onDelete,
  onTag,
}: {
  recipe: RecipeRow;
  kitchen: Kitchen;
  today: string;
  /** steht schon etwas über dem Kopf (Zurück-Knopf)? */
  notFirst: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onTag: (tag: string) => void;
}) {
  const { db, userId, householdId, canWrite } = useData();
  const ctx = { userId, householdId };
  const listFieldId = useId();
  const meal = mealOf(kitchen, recipe.id, today);
  const [wanted, setWanted] = useState<number | null>(null);
  const servings = wanted ?? meal?.servings ?? recipe.servings;
  /** „Bitte prüfen“ dazugenommen, Fehlendes weggelassen (Artikel-IDs) */
  const [extra, setExtra] = useState<ReadonlySet<string>>(new Set());
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [infoId, setInfoId] = useState<string | null>(null);
  const [chosenList, setChosenList] = useState<string | null>(null);
  useEffect(() => {
    // Vorbelegt mit der zuletzt benutzten Liste, solange niemand selbst gewählt hat
    lastUsedListId(db, householdId).then((id) => setChosenList((current) => current ?? id), () => undefined);
  }, [db, householdId]);
  const [busy, setBusy] = useState(false);

  const view = useMemo(() => viewRecipe(kitchen, recipe, servings, today), [kitchen, recipe, servings, today]);
  const toggled = (set: ReadonlySet<string>, id: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  };
  const picks = view.checks.filter((c) => (c.result.state === 'need' ? !skipped.has(c.itemId) : c.result.state === 'ask' && extra.has(c.itemId)));
  const open = view.checks.filter((c) => c.result.state === 'ask' && !extra.has(c.itemId)).length;
  const listId = (kitchen.lists.find((l) => l.id === chosenList) ?? kitchen.lists[0])?.id ?? null;
  const changesServings = meal !== null && servings !== (meal.servings ?? recipe.servings);
  const settled = meal !== null && !picks.length && !changesServings;
  const allThere = view.checks.every((c) => c.result.state === 'have' || c.result.state === 'staple');

  const count = picks.length;
  const label = count
    ? t(meal ? (count === 1 ? 'recipes.shop.addOne' : 'recipes.shop.addMany') : count === 1 ? 'recipes.shop.one' : 'recipes.shop.many', { count })
    : !meal
      ? t('recipes.shop.nothing')
      : changesServings
        ? t('recipes.shop.change', { servings: servingsText(servings) })
        : t(allThere ? 'recipes.shop.doneAll' : 'recipes.shop.done');

  async function shop() {
    if (busy) return;
    setBusy(true);
    try {
      const input = { recipeId: recipe.id, servings, listId, picks: new Set(picks.map((c) => c.itemId)) };
      // Dieselbe Warteschlange wie die Eingabezeile im Einkauf: nie zwei Einträge für denselben Artikel
      const result = await inAddQueue(() => shopRecipe(db, ctx, input, today));
      setExtra(new Set());
      setWanted(null);
      const message = result.count
        ? t(result.count === 1 ? 'recipes.shop.added.one' : 'recipes.shop.added.many', { count: result.count })
        : t('recipes.shop.planned', { title: recipe.title });
      notify.undo(message, () => {
        inAddQueue(() => undoShopRecipe(db, result)).catch((e: unknown) => showError(e, 'Vormerken rückgängig'));
      });
    } catch (error) {
      showError(error, 'Zutaten auf die Liste');
    } finally {
      setBusy(false);
    }
  }

  async function end(how: 'cooked' | 'removed') {
    try {
      const ids = await endMeal(db, ctx, recipe.id, how, today);
      setWanted(null);
      setSkipped(new Set());
      notify.undo(
        t(how === 'cooked' ? 'recipes.cooked.done' : 'recipes.unplan.done'),
        () => {
          undoEndMeal(db, ids).catch((e: unknown) => showError(e, 'Vormerkung wiederherstellen'));
        },
        t(how === 'cooked' ? 'recipes.cooked.hint' : 'recipes.unplan.hint'),
      );
    } catch (error) {
      showError(error, 'Vormerkung beenden');
    }
  }

  const steps = stepsOf(recipe.instructions);
  // Noch einmal prüfen: Den Link kann auch eine veränderte App gespeichert haben
  const sourceUrl = recipe.source_url ? cleanUrl(recipe.source_url) : null;
  const info = view.checks.find((c) => c.itemId === infoId) ?? null;
  return (
    <article className="min-w-0 pc:max-w-3xl">
      <PageHeader
        notFirst={notFirst}
        title={recipe.title}
        actions={
          canWrite ? (
            <>
              <Button variant="outline" size="icon" aria-label={t('recipes.delete')} title={t('recipes.delete')} onClick={onDelete}>
                <Trash2 />
              </Button>
              <Button variant="outline" onClick={onEdit}>
                <Pencil />
                {t('recipes.edit')}
              </Button>
            </>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-5">
        {recipe.image_path ? <Photo path={recipe.image_path} name={recipe.title} /> : null}
        <div className="-my-2 flex flex-wrap items-center gap-x-4 text-[15px] text-muted-foreground">
          {recipe.minutes ? (
            <span className="inline-flex min-h-11 items-center gap-1.5">
              <Clock aria-hidden className="size-4" />
              {t('recipes.minutes', { count: recipe.minutes })}
            </span>
          ) : null}
          {sourceUrl ? (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg font-medium text-primary hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <ExternalLink aria-hidden className="size-4" />
              {t('recipes.source')}
            </a>
          ) : null}
          {recipe.tags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => onTag(tag)}
              className="min-h-11 rounded-lg font-medium text-mod-recipes hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              #{tag}
            </button>
          ))}
        </div>

        {canWrite ? (
          <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <Button size="lg" disabled={busy || settled} onClick={() => void shop()} className="h-auto min-h-12 whitespace-normal">
              {settled ? <Check aria-hidden /> : count ? <ShoppingCart aria-hidden /> : <CookingPot aria-hidden />}
              {label}
            </Button>
            {count && kitchen.lists.length > 1 ? (
              <div className="flex items-center gap-3">
                <Label htmlFor={listFieldId} className="text-[15px]">
                  {t('recipes.shop.list')}
                </Label>
                <select id={listFieldId} value={listId ?? ''} onChange={(e) => setChosenList(e.target.value)} className={selectClass}>
                  {kitchen.lists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            {open ? <p className="text-sm text-muted-foreground">{t(open === 1 ? 'recipes.shop.ask.one' : 'recipes.shop.ask.many', { count: open })}</p> : null}
            {meal && servings < (meal.servings ?? recipe.servings) ? <p className="text-sm text-muted-foreground">{t('recipes.shop.less')}</p> : null}
            {meal ? (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => void end('cooked')}>
                  <CookingPot aria-hidden />
                  {t('recipes.cooked')}
                </Button>
                <Button variant="ghost" onClick={() => void end('removed')}>
                  <X aria-hidden />
                  {t('recipes.unplan')}
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}

        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h2 className="text-[19px] font-semibold">{t('recipes.ingredients')}</h2>
            <div className="flex items-center gap-2">
              <button type="button" className={stepButton} disabled={servings <= 1} aria-label={t('recipes.servings.less')} onClick={() => setWanted(servings - 1)}>
                <Minus aria-hidden className="size-5" />
              </button>
              <span aria-live="polite" className="inline-flex min-w-28 items-center justify-center gap-1.5 font-medium tabular-nums">
                <Users aria-hidden className="size-4 text-muted-foreground" />
                {servingsText(servings)}
              </span>
              <button
                type="button"
                className={stepButton}
                disabled={servings >= SERVINGS_MAX}
                aria-label={t('recipes.servings.more')}
                onClick={() => setWanted(servings + 1)}
              >
                <Plus aria-hidden className="size-5" />
              </button>
            </div>
          </div>
          {view.rows.length ? (
            <ul className="rounded-2xl border border-border bg-card px-2 py-1">
              {view.rows.map(({ row, amount, check }, index) => {
                const heading = row.section && row.section !== view.rows[index - 1]?.row.section ? row.section : null;
                return (
                  <li key={row.id} className="border-border not-first:border-t">
                    {heading ? <h3 className="px-2 pt-3 pb-1 font-semibold">{heading}</h3> : null}
                    <IngredientLine
                      amount={amountText(amount) || t('recipes.some')}
                      note={row.note}
                      check={check}
                      extra={extra.has(check.itemId)}
                      skipped={skipped.has(check.itemId)}
                      onToggle={canWrite ? () => setExtra(toggled(extra, check.itemId, !extra.has(check.itemId))) : null}
                      onInfo={() => setInfoId(check.itemId)}
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-muted-foreground">{t('recipes.ingredients.none')}</p>
          )}
        </section>

        {steps.length ? (
          <section className="flex flex-col gap-3">
            <h2 className="text-[19px] font-semibold">{t('recipes.steps')}</h2>
            <ol className="flex flex-col gap-3">
              {steps.map((step, index) => (
                <li key={index} className="flex gap-3">
                  <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold tabular-nums">
                    {index + 1}
                  </span>
                  <span className="min-w-0 pt-0.5 [overflow-wrap:anywhere]">{step}</span>
                </li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>

      <IngredientInfo
        check={info}
        servings={servings}
        skipped={infoId !== null && skipped.has(infoId)}
        onSkip={(skip) => infoId && setSkipped(toggled(skipped, infoId, skip))}
        onClose={() => setInfoId(null)}
      />
    </article>
  );
}

const rowButton =
  'flex min-h-13 min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/** „Bitte prüfen“ antippen nimmt die Zutat dazu, sonst öffnet der Tipp die Rechnung */
function IngredientLine({
  amount,
  note,
  check,
  extra,
  skipped,
  onToggle,
  onInfo,
}: {
  amount: string;
  note: string | null;
  check: ItemCheck;
  extra: boolean;
  skipped: boolean;
  /** null = Gast */
  onToggle: (() => void) | null;
  onInfo: () => void;
}) {
  const { state } = check.result;
  const asks = state === 'ask' && onToggle !== null;
  const buy = (state === 'need' && !skipped) || (state === 'ask' && extra);
  const Icon = buy ? ShoppingCart : state === 'ask' ? CircleHelp : state === 'need' ? X : state === 'staple' ? Package : Check;
  const content = (
    <>
      <Icon
        aria-hidden
        className={cn('size-5 shrink-0', buy ? 'text-mod-shopping' : state === 'ask' ? 'text-prio-orange' : state === 'need' ? 'text-muted-foreground' : 'text-prio-gruen')}
      />
      <span className="min-w-0 flex-1">
        <span className="block [overflow-wrap:anywhere]">
          <span className="font-semibold tabular-nums">{amount}</span> {check.name}
          {note ? <span className="text-muted-foreground">, {note}</span> : null}
        </span>
        <span className={cn('block text-sm [overflow-wrap:anywhere]', state === 'ask' && !extra ? 'font-medium text-prio-orange' : 'text-muted-foreground')}>
          {reason(check, { extra, skipped })}
        </span>
      </span>
    </>
  );
  if (!asks) {
    return (
      <div className="flex">
        <button type="button" onClick={onInfo} className={rowButton}>
          {content}
        </button>
      </div>
    );
  }
  return (
    <div className="flex items-center">
      <button type="button" aria-pressed={extra} onClick={onToggle} className={rowButton}>
        {content}
      </button>
      <button
        type="button"
        onClick={onInfo}
        aria-label={t('recipes.check.info', { name: check.name })}
        className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <Info aria-hidden className="size-5" />
      </button>
    </div>
  );
}

function Photo({ path, name }: { path: string; name: string }) {
  const url = useImage(path);
  const viewer = useHistoryOverlay(`rezeptfoto-${path}`);
  if (!url) return null;
  return (
    <>
      <button
        type="button"
        onClick={viewer.show}
        aria-label={t('files.show', { name })}
        className="block w-full overflow-hidden rounded-2xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <img src={url} alt="" className="h-52 w-full object-cover md:h-64" />
      </button>
      <ImageViewer open={viewer.open} path={path} name={name} onClose={viewer.hide} />
    </>
  );
}

/** „45 Minuten, 8 Zutaten“ */
export function recipeFacts(recipe: RecipeRow, ingredients: number): string {
  return [recipe.minutes ? t('recipes.minutes', { count: recipe.minutes }) : null, ingredientCount(ingredients)].filter(Boolean).join(', ');
}

import { useId, useState, type FormEvent } from 'react';
import { Check, CookingPot, Search, Trash2, Undo2, UtensilsCrossed, X } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { selectClass } from '@/shared/catalog/ItemFields';
import { t } from '@/shared/i18n';
import { isDay } from '@/shared/lib/days';
import { useLeaveUnsaved, useUnsaved } from '@/shared/lib/unsaved';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { notify } from '@/shared/ui/notify';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { showError } from '../data/hooks';
import { dishes, type Kitchen } from '../data/kitchen';
import { changePlan, planMeal, removeMeal, uncookMeal, undoMeals } from '../data/repository';
import { SLOTS, TITLE_MAX, type MealRow, type RecipeRow, type Slot } from '../data/tables';
import type { Cook } from './useCook';
import { fullDay } from './describe';
import { Servings } from './Servings';

export type PlanTarget =
  /** Plus an einem Tag */
  | { kind: 'day'; day: string }
  /** „Einplanen“ am Rezept */
  | { kind: 'recipe'; recipe: RecipeRow; servings: number }
  /** Gericht im Plan oder „Noch ohne Tag“; recipe null = freier Text */
  | { kind: 'meal'; meal: MealRow; recipe: RecipeRow | null };

type Props = { kitchen: Kitchen; today: string; cook: Cook; onClose: () => void };

export function PlanSheet({ target, ...props }: Props & { target: PlanTarget | null }) {
  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && props.onClose()}>
      <SheetContent
        side="bottom"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        {target?.kind === 'meal' && target.meal.cooked_at ? (
          <Cooked meal={target.meal} recipe={target.recipe} {...props} />
        ) : target ? (
          <PlanForm target={target} {...props} />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/** So weit im Voraus nimmt die Datenbank Tage an */
const MAX_PLAN_DAY = '2199-12-31';

const footer = 'flex flex-wrap gap-2';

function RecipeLink({ recipe, onClose }: { recipe: RecipeRow; onClose: () => void }) {
  const leave = useLeaveUnsaved();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const to = `/rezepte?rezept=${recipe.id}`;
  // Auf der Seite des Rezepts selbst führte es nirgendwohin
  if (params.get('rezept') === recipe.id) return null;
  return (
    <Button asChild variant="outline">
      <Link
        to={to}
        onClick={(event) => {
          event.preventDefault();
          leave(() => {
            onClose();
            void navigate(to, { state: { from: 'woche' } });
          });
        }}
      >
        <UtensilsCrossed aria-hidden />
        {t('recipes.plan.open')}
      </Link>
    </Button>
  );
}

function useRemove(meal: MealRow | null, title: string, today: string, onClose: () => void) {
  const { db, userId, householdId } = useData();
  return async () => {
    if (!meal) return;
    try {
      const undo = await removeMeal(db, { userId, householdId }, meal.id, today);
      onClose();
      notify.undo(
        t('recipes.plan.removed', { title }),
        () => {
          undoMeals(db, undo).catch((e: unknown) => showError(e, 'Gericht wieder einplanen'));
        },
        meal.recipe_id ? t('recipes.unplan.hint') : undefined,
      );
    } catch (error) {
      showError(error, 'Gericht entfernen');
    }
  };
}

function Cooked({ meal, recipe, today, onClose }: Props & { meal: MealRow; recipe: RecipeRow | null }) {
  const { db } = useData();
  const title = recipe?.title ?? meal.title ?? '';
  const remove = useRemove(meal, title, today, onClose);
  return (
    <>
      <SheetHeader>
        <SheetTitle className="pr-10 [overflow-wrap:anywhere]">{title}</SheetTitle>
        <SheetDescription>{t('recipes.plan.cooked')}</SheetDescription>
      </SheetHeader>
      <div className={cn(footer, 'px-4 pb-4')}>
        {recipe ? <RecipeLink recipe={recipe} onClose={onClose} /> : null}
        <Button
          variant="outline"
          onClick={() => {
            uncookMeal(db, meal.id).then(onClose, (e: unknown) => showError(e, 'Doch nicht gekocht'));
          }}
        >
          <Undo2 aria-hidden />
          {t('recipes.plan.uncook')}
        </Button>
        <Button variant="ghost" onClick={() => void remove()}>
          <Trash2 aria-hidden />
          {t('recipes.plan.remove')}
        </Button>
      </div>
    </>
  );
}

function PlanForm({ target, kitchen, today, cook, onClose }: Props & { target: PlanTarget }) {
  const { db, userId, householdId } = useData();
  const ctx = { userId, householdId };
  const id = useId();
  const meal = target.kind === 'meal' ? target.meal : null;
  const [form, setForm] = useState(() => ({
    recipeId: target.kind === 'day' ? null : (target.recipe?.id ?? null),
    text: '',
    day: target.kind === 'day' ? target.day : (meal?.planned_on ?? today),
    slot: (meal?.slot ?? 'dinner') as Slot,
    servings: target.kind === 'recipe' ? target.servings : (meal?.servings ?? 1),
  }));
  const patch = (next: Partial<typeof form>) => setForm((prev) => ({ ...prev, ...next }));
  useUnsaved(form);
  const leave = useLeaveUnsaved();
  const [error, setError] = useState<'day' | 'dish' | null>(null);
  const [busy, setBusy] = useState(false);
  const recipe = kitchen.recipes.find((r) => r.id === form.recipeId) ?? null;
  const title = target.kind === 'day' ? fullDay(target.day) : (target.recipe?.title ?? meal?.title ?? '');
  const remove = useRemove(meal, title, today, onClose);
  // Schon vorgemerkt: Diese Vormerkung bekommt den Tag, es entsteht keine zweite
  const waiting = !meal && recipe !== null && dishes(kitchen, today).some((m) => m.recipe.id === recipe.id && !m.planned_on);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const text = form.text.trim();
    if (!isDay(form.day) || form.day > MAX_PLAN_DAY || (form.day < today && form.day !== meal?.planned_on)) return setError('day');
    if (!meal && !recipe && !text) return setError('dish');
    setBusy(true);
    try {
      const plan = { day: form.day, slot: form.slot, servings: recipe ? form.servings : null };
      if (!meal) await planMeal(db, ctx, recipe ? { recipeId: recipe.id } : { title: text }, plan, today);
      else if (plan.day !== meal.planned_on || plan.slot !== meal.slot || plan.servings !== meal.servings) await changePlan(db, ctx, meal.id, plan, today);
      onClose();
    } catch (e) {
      showError(e, 'Gericht einplanen');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-5 px-4 pb-4">
      <SheetHeader className="px-0 pr-10 pb-0">
        <SheetTitle className="[overflow-wrap:anywhere]">{title}</SheetTitle>
        <SheetDescription>{t(target.kind === 'day' ? 'recipes.plan.hint' : meal ? 'recipes.plan.hintEdit' : 'recipes.plan.hintRecipe')}</SheetDescription>
      </SheetHeader>
      {meal ? (
        <div className={footer}>
          {recipe ? <RecipeLink recipe={recipe} onClose={onClose} /> : null}
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              leave(() => {
                onClose();
                cook.start({ title, mealId: meal.id, ...(recipe ? { recipeId: recipe.id, servings: meal.servings ?? recipe.servings } : { recipeId: null }) });
              })
            }
          >
            <CookingPot aria-hidden />
            {t(recipe ? 'recipes.cooked' : 'recipes.plan.done')}
          </Button>
        </div>
      ) : null}
      {target.kind === 'day' ? null : (
        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-day`} className="text-[15px]">
            {t('recipes.plan.day')}
          </Label>
          <input
            id={`${id}-day`}
            type="date"
            value={form.day}
            min={today}
            max={MAX_PLAN_DAY}
            onChange={(event) => {
              setError(null);
              patch({ day: event.target.value });
            }}
            aria-invalid={error === 'day' || undefined}
            aria-describedby={error === 'day' ? `${id}-day-error` : undefined}
            className={cn(selectClass, 'min-w-0')}
          />
          {error === 'day' ? (
            <p id={`${id}-day-error`} className="text-sm font-medium text-destructive">
              {t('recipes.plan.dayBroken')}
            </p>
          ) : null}
        </div>
      )}
      <div role="group" aria-label={t('recipes.plan.slot')} className="grid grid-cols-2 gap-2 pc:grid-cols-4">
        {SLOTS.map((slot) => (
          <button
            key={slot}
            type="button"
            aria-pressed={form.slot === slot}
            onClick={() => patch({ slot })}
            className={cn(
              'min-h-11 rounded-full border px-3 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
              form.slot === slot ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted',
            )}
          >
            {t(`recipes.slot.${slot}`)}
          </button>
        ))}
      </div>
      {target.kind === 'day' ? (
        <DishField
          id={`${id}-dish`}
          kitchen={kitchen}
          today={today}
          recipe={recipe}
          text={form.text}
          error={error === 'dish'}
          onText={(text) => {
            setError(null);
            patch({ text });
          }}
          onRecipe={(next) => {
            setError(null);
            patch(next ? { recipeId: next.id, servings: next.servings, text: '' } : { recipeId: null });
          }}
        />
      ) : null}
      {recipe ? <Servings value={form.servings} onChange={(servings) => patch({ servings })} /> : null}
      {waiting ? <p className="text-sm text-muted-foreground">{t('recipes.plan.waiting')}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {meal ? (
          <Button type="button" variant="ghost" onClick={() => void remove()}>
            <Trash2 aria-hidden />
            {t(meal.planned_on ? 'recipes.plan.remove' : 'recipes.unplan')}
          </Button>
        ) : null}
        <Button type="submit" disabled={busy} className="ml-auto">
          <Check aria-hidden />
          {t(meal?.planned_on ? 'recipes.plan.save' : 'recipes.plan.add')}
        </Button>
      </div>
    </form>
  );
}

const SUGGESTIONS = 6;

/** Rezept suchen oder einfach etwas eintippen („Reste“) */
function DishField({
  id,
  kitchen,
  today,
  recipe,
  text,
  error,
  onText,
  onRecipe,
}: {
  id: string;
  kitchen: Kitchen;
  today: string;
  recipe: RecipeRow | null;
  text: string;
  error: boolean;
  onText: (text: string) => void;
  onRecipe: (recipe: RecipeRow | null) => void;
}) {
  if (recipe) {
    return (
      <div className="flex min-h-13 items-center gap-3 rounded-xl border border-border bg-card pl-4">
        <UtensilsCrossed aria-hidden className="size-5 shrink-0 text-mod-recipes" />
        <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{recipe.title}</span>
        <Button type="button" variant="ghost" size="icon" aria-label={t('recipes.plan.other')} title={t('recipes.plan.other')} onClick={() => onRecipe(null)}>
          <X aria-hidden />
        </Button>
      </div>
    );
  }
  const query = text.trim().toLowerCase();
  // Vorgemerktes zuerst: Dafür ist schon eingekauft
  const waiting = new Set(dishes(kitchen, today).filter((m) => !m.planned_on).map((m) => m.recipe.id));
  const found = kitchen.recipes
    .filter((r) => r.title.toLowerCase().includes(query))
    .sort((a, b) => Number(waiting.has(b.id)) - Number(waiting.has(a.id)))
    .slice(0, SUGGESTIONS);
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id} className="text-[15px]">
        {t('recipes.plan.dish')}
      </Label>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-mod-recipes" />
        <input
          id={id}
          value={text}
          maxLength={TITLE_MAX}
          autoComplete="off"
          placeholder={t('recipes.plan.dishPlaceholder')}
          onChange={(event) => onText(event.target.value)}
          aria-invalid={error || undefined}
          aria-describedby={error || query ? `${id}-hint` : undefined}
          className={cn(selectClass, 'pl-11')}
        />
      </div>
      {error || query ? (
        <p id={`${id}-hint`} className={cn('text-sm', error ? 'font-medium text-destructive' : 'text-muted-foreground')}>
          {t(error ? 'recipes.plan.dishMissing' : 'recipes.plan.free')}
        </p>
      ) : null}
      {found.length ? (
        <ul className="rounded-2xl border border-border bg-card px-2 py-1">
          {found.map((r) => (
            <li key={r.id} className="border-border not-first:border-t">
              <button
                type="button"
                onClick={() => onRecipe(r)}
                className="flex min-h-12 w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                <UtensilsCrossed aria-hidden className="size-5 shrink-0 text-mod-recipes" />
                <span className="min-w-0 flex-1">
                  <span className="block [overflow-wrap:anywhere]">{r.title}</span>
                  {waiting.has(r.id) || r.minutes ? (
                    <span className="block text-sm text-muted-foreground">{waiting.has(r.id) ? t('recipes.planned') : t('recipes.minutes', { count: r.minutes! })}</span>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

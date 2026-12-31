import { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Plus, ShoppingCart } from 'lucide-react';
import { Link } from 'react-router';
import { t } from '@/shared/i18n';
import { addDays, daysBetween, mondayOf } from '@/shared/lib/days';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { GestureZone } from '@/shared/ui/gesture-zone';
import { byDay, dishes, viewWeek, type Kitchen } from '../data/kitchen';
import type { MealRow, RecipeRow } from '../data/tables';
import { dayParts, fullDay, servingsText, weekRange } from './describe';
import { PlanSheet, type PlanTarget } from './PlanSheet';
import type { Cook } from './useCook';
import { WeekShopSheet } from './WeekShopSheet';

const line = 'flex min-h-12 w-full min-w-0 items-center gap-3 rounded-lg px-2 py-2 text-left';
const tappable = 'transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';

/** Reiter „Wochenplan“: oben Vorgemerktes ohne Tag, dann Montag bis Sonntag. Gäste sehen alles, ändern nichts. */
export function WeekPlan({ kitchen, today, monday, cook, onWeek }: { kitchen: Kitchen; today: string; monday: string; cook: Cook; onWeek: (monday: string) => void }) {
  const { canWrite } = useData();
  const [target, setTarget] = useState<PlanTarget | null>(null);
  const [shopping, setShopping] = useState(false);
  const recipes = new Map(kitchen.recipes.map((r) => [r.id, r]));
  const planned = kitchen.meals
    .filter((m) => m.planned_on && (m.recipe_id ? recipes.has(m.recipe_id) : m.title))
    .sort(byDay);
  const waiting = dishes(kitchen, today).filter((m) => !m.planned_on);
  const open = viewWeek(kitchen, monday, today).dishes.length;
  const weeks = daysBetween(mondayOf(today), monday) / 7;
  const name = weeks === 0 ? t('recipes.week.this') : weeks === 1 ? t('recipes.week.next') : weeks === -1 ? t('recipes.week.last') : null;
  const range = weekRange(monday);
  const move = (step: 1 | -1) => onWeek(addDays(monday, step * 7));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon" aria-label={t('recipes.week.back')} title={t('recipes.week.back')} onClick={() => move(-1)}>
          <ChevronLeft aria-hidden />
        </Button>
        <button
          type="button"
          title={t('recipes.week.this')}
          onClick={() => onWeek(mondayOf(today))}
          className="min-h-11 flex-1 rounded-lg focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <span aria-live="polite">
            <span className="block text-lg leading-6 font-semibold">{name ?? range}</span>
            {name ? <span className="block text-sm text-muted-foreground">{range}</span> : null}
          </span>
        </button>
        <Button variant="outline" size="icon" aria-label={t('recipes.week.forward')} title={t('recipes.week.forward')} onClick={() => move(1)}>
          <ChevronRight aria-hidden />
        </Button>
      </div>
      {canWrite && open ? (
        <Button size="lg" variant="outline" onClick={() => setShopping(true)}>
          <ShoppingCart aria-hidden className="text-mod-shopping" />
          {t('recipes.week.shop')}
        </Button>
      ) : null}
      {waiting.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-semibold text-muted-foreground">{t('recipes.week.waiting')}</h2>
          <ul className="rounded-2xl border border-border bg-card px-2 py-1">
            {waiting.map(({ recipe, ...meal }) => (
              <li key={meal.id} className="border-border not-first:border-t">
                <MealLine meal={meal as MealRow} recipe={recipe} onEdit={canWrite ? setTarget : null} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <GestureZone start={monday} swipe={{ can: () => true, go: move }} pinch={null}>
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
          {Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((day) => {
            const meals = planned.filter((m) => m.planned_on === day);
            const { weekday, date } = dayParts(day);
            return (
              <li key={day} aria-label={fullDay(day)} className="flex items-start gap-1 py-2 pr-2 pl-4">
                <span aria-hidden className={cn('w-9 shrink-0 pt-1.5 text-sm', day === today ? 'font-semibold text-mod-recipes' : 'text-muted-foreground')}>
                  <span className="block">{weekday}</span>
                  <span className="block text-base font-semibold tabular-nums">{date}</span>
                </span>
                <ul className="min-w-0 flex-1">
                  {meals.map((meal) => (
                    <li key={meal.id}>
                      <MealLine meal={meal} recipe={recipes.get(meal.recipe_id ?? '') ?? null} onEdit={canWrite ? setTarget : null} />
                    </li>
                  ))}
                  {meals.length ? null : <li className={cn(line, 'text-muted-foreground')}>{t('recipes.week.nothing')}</li>}
                </ul>
                {canWrite && day >= today ? (
                  <Button variant="ghost" size="icon" className="mt-0.5 shrink-0 text-muted-foreground" aria-label={t('recipes.week.add', { day: fullDay(day) })} onClick={() => setTarget({ kind: 'day', day })}>
                    <Plus aria-hidden />
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </GestureZone>
      <PlanSheet target={target} kitchen={kitchen} today={today} cook={cook} onClose={() => setTarget(null)} />
      <WeekShopSheet open={shopping} kitchen={kitchen} monday={monday} today={today} onClose={() => setShopping(false)} />
    </div>
  );
}

/** Gäste öffnen damit das Rezept, alle anderen das Blatt mit Tag, Mahlzeit und „Gekocht“ */
function MealLine({ meal, recipe, onEdit }: { meal: MealRow; recipe: RecipeRow | null; onEdit: ((target: PlanTarget) => void) | null }) {
  const facts = [
    meal.slot ? t(`recipes.slot.${meal.slot}`) : null,
    recipe ? servingsText(meal.servings ?? recipe.servings) : null,
    meal.slot ? null : t('recipes.week.waitingNote'),
  ].filter(Boolean);
  const content = (
    <>
      <span className="min-w-0 flex-1">
        <span className={cn('block font-medium [overflow-wrap:anywhere]', meal.cooked_at && 'text-muted-foreground')}>{recipe?.title ?? meal.title}</span>
        <span className="block text-sm text-muted-foreground">{facts.join(', ')}</span>
      </span>
      {meal.cooked_at ? (
        <>
          <Check aria-hidden className="size-5 shrink-0 text-prio-gruen" />
          <span className="sr-only">{t('recipes.cooked')}</span>
        </>
      ) : null}
    </>
  );
  if (onEdit) {
    return (
      <button type="button" onClick={() => onEdit({ kind: 'meal', meal, recipe })} className={cn(line, tappable)}>
        {content}
      </button>
    );
  }
  return recipe ? (
    <Link to={`/rezepte?rezept=${recipe.id}`} state={{ from: 'woche' }} className={cn(line, tappable)}>
      {content}
    </Link>
  ) : (
    <div className={line}>{content}</div>
  );
}

import { useState, type ReactNode } from 'react';
import { inAddQueue } from '@/modules/shopping/api';
import { AppError } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { dayLabel } from '@/shared/lib/days';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { notify } from '@/shared/ui/notify';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { cookQuestion, planTake, type TakePlan } from '../data/cook';
import { showError } from '../data/hooks';
import type { Kitchen } from '../data/kitchen';
import { cookMeal, deductStock, undoCooking, undoMeals, type MealUndo } from '../data/repository';
import { amountsText } from './describe';

export type CookInput = {
  title: string;
  /** die Planung; null = die nächste offene oder gar keine */
  mealId: string | null;
  /** läuft, sobald das Gericht als gekocht gilt */
  after?: () => void;
} & ({ recipeId: string; servings: number } | { recipeId: null });

export type Cook = { start: (input: CookInput) => void };

type Question = { input: CookInput; ask: 'again' | 'otherDay'; mealId: string | null; day: string | null };
type Taking = { title: string; recipeId: string; servings: number; meals: MealUndo };

/**
 * „Gekocht“, überall gleich: nachfragen, wenn es doppelt oder für einen anderen Tag wäre, als gekocht vermerken und danach, falls etwas davon im
 * Vorrat steht, das Abziehen anbieten. `element` muss auf der Seite stehen bleiben, auch wenn darin zu einem anderen Rezept gewechselt wird.
 */
export function useCook(kitchen: Kitchen | undefined, today: string): Cook & { element: ReactNode } {
  const { db, userId, householdId } = useData();
  const ctx = { userId, householdId };
  const [question, setQuestion] = useState<Question | null>(null);
  const [asking, setAsking] = useState(false);
  const [taking, setTaking] = useState<Taking | null>(null);
  const [busy, setBusy] = useState(false);

  const ask = (next: Question) => {
    setQuestion(next);
    setAsking(true);
  };

  function start(input: CookInput) {
    if (!kitchen) return;
    if (input.recipeId === null) return void run(input, input.mealId);
    const { ask: why, meal } = cookQuestion(kitchen, input.recipeId, input.mealId, today);
    if (why) ask({ input, ask: why, mealId: meal?.id ?? null, day: meal?.planned_on ?? null });
    else void run(input, meal?.id ?? null);
  }

  const doneNotice = (title: string, meals: MealUndo) =>
    notify.undo(t('recipes.cooked.done', { title }), () => {
      undoMeals(db, meals).catch((e: unknown) => showError(e, 'Gekocht zurücknehmen'));
    });

  async function run(input: CookInput, mealId: string | null) {
    if (busy || !kitchen) return;
    setBusy(true);
    try {
      const meals = await cookMeal(db, ctx, mealId || input.recipeId === null ? { mealId: mealId ?? '' } : { recipeId: input.recipeId, servings: input.servings, mealId: null }, today);
      // Inzwischen woanders gekocht oder entfernt
      if (!meals) {
        if (input.recipeId === null) throw new AppError('recipes.error.mealGone');
        return ask({ input, ask: 'again', mealId: null, day: null });
      }
      input.after?.();
      const recipe = input.recipeId === null ? undefined : kitchen.recipes.find((r) => r.id === input.recipeId);
      if (input.recipeId !== null && recipe) {
        const plan = planTake(kitchen, { recipe, servings: input.servings }, today);
        if (plan.items.length || plan.manual.length) return setTaking({ title: input.title, recipeId: recipe.id, servings: input.servings, meals });
      }
      doneNotice(input.title, meals);
    } catch (error) {
      showError(error, 'Als gekocht vermerken');
    } finally {
      setBusy(false);
    }
  }

  async function take(picks: ReadonlySet<string>) {
    if (!taking || busy) return;
    setBusy(true);
    const { title, meals, recipeId, servings } = taking;
    try {
      // Dieselbe Warteschlange wie der Einkauf: Unter dem Mindestbestand kommt etwas auf die Liste
      const taken = await inAddQueue(() => deductStock(db, ctx, { recipeId, servings, picks }, today));
      setTaking(null);
      notify.undo(
        t('recipes.take.done'),
        () => {
          inAddQueue(() => undoCooking(db, meals, taken)).catch((e: unknown) => showError(e, 'Kochen zurücknehmen'));
        },
        taken.added.length ? t(taken.added.length === 1 ? 'recipes.take.restock.one' : 'recipes.take.restock.many', { count: taken.added.length }) : title,
      );
    } catch (error) {
      showError(error, 'Vom Vorrat abziehen');
    } finally {
      setBusy(false);
    }
  }

  const recipe = taking ? kitchen?.recipes.find((r) => r.id === taking.recipeId) : undefined;
  const element = (
    <>
      {question ? (
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title={t(`recipes.cook.${question.ask}.title`)}
          description={t(`recipes.cook.${question.ask}.text`, { title: question.input.title, day: question.day ? dayLabel(question.day, today) : '' })}
          confirmLabel={t(`recipes.cook.${question.ask}.confirm`)}
          onConfirm={() => void run(question.input, question.mealId)}
        />
      ) : null}
      <TakeSheet
        plan={taking && kitchen && recipe ? planTake(kitchen, { recipe, servings: taking.servings }, today) : null}
        busy={busy}
        onTake={(picks) => void take(picks)}
        onClose={() => {
          if (!taking) return;
          setTaking(null);
          doneNotice(taking.title, taking.meals);
        }}
      />
    </>
  );
  return { start, element };
}

/** „Vom Vorrat abziehen?“ Schließen heißt „Nichts abziehen“, deshalb ohne Rückfrage nach Ungespeichertem */
function TakeSheet({ plan, onClose, ...props }: { plan: TakePlan | null; busy: boolean; onTake: (picks: ReadonlySet<string>) => void; onClose: () => void }) {
  return (
    <Sheet open={plan !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="bottom"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)?.focus();
        }}
        className="mx-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto sm:rounded-b-none"
      >
        {plan ? <TakeForm plan={plan} onClose={onClose} {...props} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function TakeForm({ plan, busy, onTake, onClose }: { plan: TakePlan; busy: boolean; onTake: (picks: ReadonlySet<string>) => void; onClose: () => void }) {
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const picks = plan.items.filter((i) => !skipped.has(i.itemId));
  return (
    <div className="flex flex-col gap-4 px-4 pb-4">
      <SheetHeader className="px-0 pr-10 pb-0">
        <SheetTitle>{t('recipes.take.title')}</SheetTitle>
        <SheetDescription>{t(plan.items.length ? 'recipes.take.hint' : 'recipes.take.hintManual')}</SheetDescription>
      </SheetHeader>
      {plan.items.length ? (
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card px-4">
          {plan.items.map((item) => (
            <li key={item.itemId}>
              <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
                <Checkbox
                  checked={!skipped.has(item.itemId)}
                  onCheckedChange={(on) => {
                    const next = new Set(skipped);
                    if (on === true) next.delete(item.itemId);
                    else next.add(item.itemId);
                    setSkipped(next);
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium [overflow-wrap:anywhere]">{item.name}</span>
                  <span className="block text-sm text-muted-foreground tabular-nums">
                    {t(item.after.length ? 'recipes.take.after' : 'recipes.take.gone', { before: amountsText(item.before), after: amountsText(item.after) })}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      {plan.manual.length ? (
        <section className="flex flex-col gap-1 rounded-2xl bg-muted px-4 py-3">
          <h3 className="font-medium">{t('recipes.take.manual')}</h3>
          <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
            {plan.manual.map((m) => (
              <li key={m.itemId} className="[overflow-wrap:anywhere]">
                {t('recipes.take.manualLine', { need: `${amountsText(m.need)} ${m.name}`.trim(), stock: amountsText(m.stock) || t('recipes.info.noAmount') })}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {plan.items.length ? (
        <div className="flex flex-col gap-2">
          <Button size="lg" disabled={busy || !picks.length} onClick={() => onTake(new Set(picks.map((i) => i.itemId)))}>
            {t('recipes.take.do')}
          </Button>
          <Button size="lg" variant="ghost" onClick={onClose}>
            {t('recipes.take.none')}
          </Button>
        </div>
      ) : (
        <Button size="lg" onClick={onClose}>
          {t('common.done')}
        </Button>
      )}
    </div>
  );
}

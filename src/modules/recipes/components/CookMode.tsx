import { useEffect, useId, useMemo, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, MonitorSmartphone, X } from 'lucide-react';
import { reportError } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { PageHeader } from '@/shared/ui/page-header';
import { amountText } from '../data/amounts';
import { keepProgress, readProgress } from '../data/cookProgress';
import { viewRecipe, type Kitchen } from '../data/kitchen';
import type { RecipeRow } from '../data/tables';
import { stepsOf } from '../data/text';
import { servingsText } from './describe';
import type { Cook } from './useCook';

/** Bildschirm anlassen, solange die Seite sichtbar ist. false = dieses Gerät kann das nicht. */
function useAwake(): boolean {
  const [works, setWorks] = useState('wakeLock' in navigator);
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const hold = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then(
        (next) => {
          if (over) void next.release();
          else lock = next;
          setWorks(true);
        },
        (error: unknown) => {
          // Zum Beispiel im Energiesparmodus
          reportError(error, 'Bildschirm anlassen');
          setWorks(false);
        },
      );
    };
    hold();
    // Der Browser löst die Sperre, sobald die Seite verdeckt ist
    document.addEventListener('visibilitychange', hold);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', hold);
      void lock?.release();
    };
  }, []);
  return works;
}

/** Kochmodus: ein Schritt groß, Zutaten aufklappbar. Gäste dürfen ihn nutzen, ohne „Gekocht“. */
export function CookMode({ recipe, kitchen, today, cook, onClose }: { recipe: RecipeRow; kitchen: Kitchen; today: string; cook: Cook; onClose: () => void }) {
  const { canWrite } = useData();
  const ingredientsId = useId();
  const awake = useAwake();
  const steps = stepsOf(recipe.instructions);
  const [progress, setProgress] = useState(() => readProgress(recipe.id) ?? { step: 0, servings: recipe.servings, mealId: null });
  const [showing, setShowing] = useState(false);
  // Das Rezept kann inzwischen kürzer sein
  const step = Math.min(Math.max(progress.step, 0), steps.length - 1);
  const last = step === steps.length - 1;
  const rows = useMemo(() => viewRecipe(kitchen, recipe, progress.servings, today).rows, [kitchen, recipe, progress.servings, today]);

  const go = (to: number) => {
    const next = { ...progress, step: to };
    keepProgress(recipe.id, next);
    setProgress(next);
    window.scrollTo(0, 0);
  };
  const finish = () => {
    const leave = () => {
      keepProgress(recipe.id, null);
      onClose();
    };
    if (canWrite) cook.start({ title: recipe.title, recipeId: recipe.id, servings: progress.servings, mealId: progress.mealId, after: leave });
    else leave();
  };

  return (
    <article className="flex min-h-[calc(100dvh-9rem)] min-w-0 flex-col pc:max-w-3xl">
      <PageHeader
        title={recipe.title}
        topActions
        actions={
          <Button variant="outline" size="icon" aria-label={t('recipes.cook.close')} title={t('recipes.cook.close')} onClick={onClose}>
            <X aria-hidden />
          </Button>
        }
      />
      <div className="flex flex-1 flex-col gap-5">
        <div aria-hidden className="flex gap-1.5">
          {steps.map((_, index) => (
            <span key={index} className={cn('h-1.5 flex-1 rounded-full', index <= step ? 'bg-mod-recipes' : 'bg-muted')} />
          ))}
        </div>
        <div aria-live="polite" className="flex flex-col gap-3">
          <p className="text-muted-foreground">{t('recipes.cook.step', { step: step + 1, count: steps.length })}</p>
          <p className="text-2xl leading-9 font-medium [overflow-wrap:anywhere]">{steps[step]}</p>
        </div>
        {rows.length ? (
          <section className="rounded-2xl border border-border bg-card">
            <button
              type="button"
              aria-expanded={showing}
              aria-controls={ingredientsId}
              onClick={() => setShowing(!showing)}
              className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 py-2 text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{t('recipes.ingredients')}</span>
                <span className="block text-sm text-muted-foreground">{servingsText(progress.servings)}</span>
              </span>
              <ChevronDown aria-hidden className={cn('size-5 shrink-0 text-muted-foreground transition-transform', showing && 'rotate-180')} />
            </button>
            <ul id={ingredientsId} hidden={!showing} className="flex flex-col gap-2 px-4 pb-4 text-lg">
              {rows.map(({ row, amount, check }) => (
                <li key={row.id} className="[overflow-wrap:anywhere]">
                  <span className="font-semibold tabular-nums">{amountText(amount) || t('recipes.some')}</span> {check.name}
                  {row.note ? <span className="text-muted-foreground">, {row.note}</span> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {awake ? null : (
          <p className="flex gap-3 px-1 text-[15px] text-muted-foreground">
            <MonitorSmartphone aria-hidden className="mt-0.5 size-5 shrink-0" />
            {t('recipes.cook.sleeps')}
          </p>
        )}
        <div className="sticky bottom-0 mt-auto flex gap-3 bg-background pt-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)]">
          <Button size="lg" variant="outline" className="h-14 flex-1" disabled={step === 0} onClick={() => go(step - 1)}>
            <ArrowLeft aria-hidden />
            {t('recipes.cook.back')}
          </Button>
          <Button size="lg" className="h-14 flex-2" onClick={() => (last ? finish() : go(step + 1))}>
            <Check aria-hidden />
            {t(last ? 'recipes.cook.finish' : 'recipes.cook.done')}
          </Button>
        </div>
      </div>
    </article>
  );
}

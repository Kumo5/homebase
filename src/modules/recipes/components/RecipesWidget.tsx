import { useMemo } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { Thumbnail } from '@/shared/files/Thumbnail';
import { t } from '@/shared/i18n';
import { addDays, dayLabel } from '@/shared/lib/days';
import { useToday } from '@/shared/lib/useToday';
import type { WidgetProps } from '@/shared/modules/types';
import { WidgetCards, WidgetColumns, WidgetList } from '@/shared/ui/home-widget';
import { useDishLines } from '../data/dishLines';
import { useRecentRecipes } from '../data/useRecent';

/** So viele Tage ab heute; in Groß die ganze Woche */
const DAYS = { widget: 2, wide: 4, large: 7 };

/** Widget „Rezepte“: was es heute und an den nächsten Tagen gibt. Ohne Plan die auf diesem Gerät zuletzt angesehenen, Breit zwei und Groß vier mit Foto */
export default function RecipesWidget({ size }: WidgetProps) {
  const lines = useDishLines();
  const today = useToday();
  const planned = useMemo(
    () =>
      lines &&
      Array.from({ length: DAYS.large }, (_, i) => addDays(today, i)).flatMap((day) => {
        const open = (lines.get(day) ?? []).filter((line) => !line.cooked);
        return open.length ? [{ key: day, text: open.map((line) => line.title).join(', '), sub: dayLabel(day, today) }] : [];
      }),
    [lines, today],
  );
  const near = useMemo(() => planned?.filter((d) => d.key < addDays(today, DAYS[size])), [planned, today, size]);
  const recipes = useRecentRecipes(size === 'large' ? 4 : undefined);
  const rows = useMemo(() => recipes?.map((r) => ({ key: r.id, text: r.title })), [recipes]);
  if (!recipes || !rows || !planned || !near) return null;
  if (planned.length) return size === 'widget' ? <WidgetList items={near} empty={t('recipes.widget.none')} /> : <WidgetColumns items={near} empty={t('recipes.week.nothing')} />;
  if (size === 'widget' || !recipes.length) return <WidgetList items={rows} empty={t('recipes.tile.none')} />;
  return (
    <WidgetCards size={size} items={recipes} itemKey={(r) => r.id}>
      {(r) => (
        <>
          <span className="relative grid min-h-0 flex-1 place-items-center overflow-hidden rounded-xl bg-mod-recipes/12 text-mod-recipes">
            <UtensilsCrossed aria-hidden className="size-7" strokeWidth={1.75} />
            <Thumbnail path={r.image_path} className="absolute inset-0 size-full rounded-none" />
          </span>
          <span className="block shrink-0">
            <span className="line-clamp-2 leading-[22px] [overflow-wrap:anywhere]">{r.title}</span>
            {r.minutes ? <span className="block text-sm text-muted-foreground">{t('recipes.minutes', { count: r.minutes })}</span> : null}
          </span>
        </>
      )}
    </WidgetCards>
  );
}

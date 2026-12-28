import { useMemo } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { Thumbnail } from '@/shared/files/Thumbnail';
import { t } from '@/shared/i18n';
import type { WidgetProps } from '@/shared/modules/types';
import { WidgetCards, WidgetList } from '@/shared/ui/home-widget';
import { useRecentRecipes } from '../data/useRecent';

/** Widget „Rezepte“: die auf diesem Gerät zuletzt angesehenen; Breit zwei und Groß vier mit Foto */
export default function RecipesWidget({ size }: WidgetProps) {
  const recipes = useRecentRecipes(size === 'large' ? 4 : undefined);
  const rows = useMemo(() => recipes?.map((r) => ({ key: r.id, text: r.title })), [recipes]);
  if (!recipes || !rows) return null;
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

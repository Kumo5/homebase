import { Plus, UtensilsCrossed } from 'lucide-react';
import { Thumbnail } from '@/shared/files/Thumbnail';
import { t } from '@/shared/i18n';
import type { TileProps } from '@/shared/modules/types';
import { useData } from '@/shared/sync/DataProvider';
import { HomeTile, HomeTileSkeleton, TileAction, TileCard, TileCards, TileFrame, TileLink, TileNote, TileText } from '@/shared/ui/home-tile';
import { useRecentRecipes } from '../data/useRecent';

/** Kachel „Rezepte“: die drei auf diesem Gerät zuletzt angesehenen, sonst die neuesten; Breit mit Foto und Dauer, Groß sechs davon */
export default function RecipesTile({ size }: TileProps) {
  const { canWrite } = useData();
  const recipes = useRecentRecipes(size === 'large' ? 6 : 3);
  if (!recipes) return <HomeTileSkeleton size={size} />;

  const head = {
    title: t('module.recipes'),
    icon: UtensilsCrossed,
    accent: 'recipes',
    to: '/rezepte',
    footer: canWrite ? (
      <TileAction to="/rezepte?neu=rezept">
        <Plus aria-hidden className="size-4 text-mod-recipes" />
        {t('recipes.new')}
      </TileAction>
    ) : null,
  } as const;

  if (size !== 'small') {
    return (
      <TileFrame {...head} size={size}>
        {recipes.length ? (
          <TileCards size={size} label={t('recipes.tile.recent')} items={recipes} itemKey={(recipe) => recipe.id}>
            {(recipe) => (
              <TileCard to={`/rezepte?rezept=${recipe.id}`}>
                <span className="relative grid min-h-0 flex-1 place-items-center bg-mod-recipes/12 text-mod-recipes">
                  <UtensilsCrossed aria-hidden className="size-7" strokeWidth={1.75} />
                  <Thumbnail path={recipe.image_path} className="absolute inset-0 size-full rounded-none" />
                </span>
                <span className="flex flex-col gap-1 px-4 py-3">
                  <span className="line-clamp-2 leading-[22px] font-semibold [overflow-wrap:anywhere]">{recipe.title}</span>
                  {recipe.minutes ? <span className="text-sm text-muted-foreground">{t('recipes.minutes', { count: recipe.minutes })}</span> : null}
                </span>
              </TileCard>
            )}
          </TileCards>
        ) : (
          <TileNote>{t('recipes.tile.none')}</TileNote>
        )}
      </TileFrame>
    );
  }

  return (
    <HomeTile {...head} label={t('recipes.tile.recent')} items={recipes} itemKey={(recipe) => recipe.id} empty={t('recipes.tile.none')} more="/rezepte">
      {(recipe) => (
        <TileLink to={`/rezepte?rezept=${recipe.id}`}>
          <TileText>{recipe.title}</TileText>
        </TileLink>
      )}
    </HomeTile>
  );
}

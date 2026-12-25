import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, UtensilsCrossed } from 'lucide-react';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { HomeTile, HomeTileSkeleton, TileAction, TileLink, TileText } from '@/shared/ui/home-tile';
import { readRecent, tileRecipes } from '../data/recent';
import type { RecipeRow } from '../data/tables';

/** Kachel „Rezepte“: die drei auf diesem Gerät zuletzt angesehenen, sonst die neuesten */
export default function RecipesTile() {
  const { db, householdId, canWrite } = useData();
  const data = useLiveQuery(async () => {
    const [rows, recent] = await Promise.all([db.rows('recipes').where('household_id').equals(householdId).toArray(), readRecent(db, householdId)]);
    return { householdId, recipes: tileRecipes(rows as RecipeRow[], recent) };
  }, [db, householdId]);
  // Beim Haushaltswechsel liefert die Abfrage kurz noch den alten Stand: nichts davon zeigen
  if (data?.householdId !== householdId) return <HomeTileSkeleton />;

  return (
    <HomeTile
      title={t('module.recipes')}
      icon={UtensilsCrossed}
      accent="recipes"
      to="/rezepte"
      label={t('recipes.tile.recent')}
      items={data.recipes}
      itemKey={(recipe) => recipe.id}
      empty={t('recipes.tile.none')}
      more="/rezepte"
      footer={
        canWrite ? (
          <TileAction to="/rezepte?neu=rezept">
            <Plus aria-hidden className="size-4 text-mod-recipes" />
            {t('recipes.new')}
          </TileAction>
        ) : null
      }
    >
      {(recipe) => (
        <TileLink to={`/rezepte?rezept=${recipe.id}`}>
          <TileText>{recipe.title}</TileText>
        </TileLink>
      )}
    </HomeTile>
  );
}

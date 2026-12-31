import { UtensilsCrossed } from 'lucide-react';
import { Link } from 'react-router';
import { Thumbnail } from '@/shared/files/Thumbnail';
import { cn } from '@/shared/lib/utils';
import { ModuleIcon } from '@/shared/ui/module-icon';
import type { Kitchen } from '../data/kitchen';
import type { RecipeRow } from '../data/tables';
import { servingsText } from './describe';
import { recipeFacts } from './RecipeDetail';

export type ListedRecipe = { recipe: RecipeRow; servings?: number; /** statt Dauer und Zahl der Zutaten */ line?: string };

export function RecipeList({
  title,
  recipes,
  kitchen,
  activeId,
  replace,
}: {
  title: string | null;
  recipes: readonly ListedRecipe[];
  kitchen: Kitchen;
  activeId: string | null;
  /** Liste und Rezept nebeneinander: Durchklicken füllt den Verlauf nicht */
  replace: boolean;
}) {
  return (
    <section className="flex flex-col gap-2">
      {title ? <h2 className="px-1 text-sm font-semibold text-muted-foreground">{title}</h2> : null}
      <ul className="rounded-2xl border border-border bg-card px-2 py-1">
        {recipes.map(({ recipe, servings, line }) => (
          <li key={recipe.id} className="border-border not-first:border-t">
            <Link
              to={`/rezepte?rezept=${recipe.id}`}
              replace={replace}
              state={{ from: 'liste' }}
              aria-current={recipe.id === activeId ? 'page' : undefined}
              className={cn(
                'my-1 flex min-h-14 items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                recipe.id === activeId && 'bg-muted',
              )}
            >
              <Thumbnail path={recipe.image_path} className="size-10" fallback={<ModuleIcon icon={UtensilsCrossed} accent="recipes" />} />
              <span className="min-w-0 flex-1">
                <span className="block font-medium [overflow-wrap:anywhere]">{recipe.title}</span>
                <span className="block text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  {line ? line : servings ? servingsText(servings) : recipeFacts(recipe, kitchen.ingredients.get(recipe.id)?.length ?? 0)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

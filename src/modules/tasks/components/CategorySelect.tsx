import { ChevronDown } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { colorClasses } from '@/shared/ui/colors';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import type { CategoryRow } from '../data/tables';
import { categoryIcon } from './categoryStyle';

function Choice({ category }: { category: CategoryRow }) {
  const Icon = categoryIcon(category.icon);
  return (
    <>
      <Icon aria-hidden className={cn('size-5', colorClasses(category.color).text)} />
      <span className="min-w-0 [overflow-wrap:anywhere]">{category.name}</span>
    </>
  );
}

/** Kategorie einer Aufgabe wählen: zwei klar getrennte Abschnitte, „Kategorien“ und „Putzplan-Bereiche“ */
export function CategorySelect({
  id,
  labelId,
  categories,
  value,
  onChange,
}: {
  id: string;
  /** ID der sichtbaren Beschriftung */
  labelId: string;
  categories: readonly CategoryRow[];
  value: string;
  onChange: (category: CategoryRow | null) => void;
}) {
  const chosen = categories.find((c) => c.id === value) ?? null;
  const normal = categories.filter((c) => !c.cleaning_area);
  const areas = categories.filter((c) => c.cleaning_area);
  const section = (key: string, title: string, rows: readonly CategoryRow[]) =>
    rows.length ? (
      <DropdownMenuGroup aria-labelledby={`${id}-${key}`}>
        <DropdownMenuSeparator className="my-2" />
        <DropdownMenuLabel id={`${id}-${key}`} className="px-3 pt-1 pb-1.5 text-sm font-semibold text-muted-foreground">{title}</DropdownMenuLabel>
        {rows.map((c) => (
          <DropdownMenuRadioItem key={c.id} value={c.id} className="gap-3">
            <Choice category={c} />
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuGroup>
    ) : null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" id={id} aria-labelledby={`${labelId} ${id}`} className={cn(selectClass, 'flex h-auto min-h-11 items-center gap-3 py-2 text-left')}>
          <span className="flex min-w-0 flex-1 items-center gap-3">
            {chosen ? <Choice category={chosen} /> : t('tasks.category.none')}
          </span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-(--radix-dropdown-menu-trigger-width)">
        <DropdownMenuRadioGroup value={chosen?.id ?? ''} onValueChange={(next) => onChange(categories.find((c) => c.id === next) ?? null)}>
          <DropdownMenuRadioItem value="">{t('tasks.category.none')}</DropdownMenuRadioItem>
          {section('kategorien', t('tasks.category.title'), normal)}
          {section('bereiche', t('tasks.area.sectionTitle'), areas)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

import { useId, useMemo, useState } from 'react';
import { ArrowLeft, ListChecks, Search, Star, Store, Trash2 } from 'lucide-react';
import { knownItems } from '@/shared/catalog/manage';
import { searchKey } from '@/shared/catalog/names';
import type { CategoryRow, ItemRow, StoreRow } from '@/shared/catalog/tables';
import { formatQuantity } from '@/shared/catalog/units';
import { ImageZoomButton } from '@/shared/files/ImageZoomButton';
import { Thumbnail } from '@/shared/files/Thumbnail';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { PageHeader } from '@/shared/ui/page-header';
import { GroupTitle } from './EntryGroups';

type Group = { key: string; category: CategoryRow | null; items: ItemRow[] };

/** Artikel nach Kategorie (Supermarkt-Reihenfolge), darin alphabetisch; ohne/gelöschte Kategorie ans Ende */
function groupItems(items: readonly ItemRow[], categories: readonly CategoryRow[]): Group[] {
  const groups = new Map<string, Group>();
  const byId = new Map(categories.map((c) => [c.id, c]));
  for (const item of items) {
    const category = (item.category_id && byId.get(item.category_id)) || null;
    const key = category?.id ?? 'none';
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { key, category, items: [] }));
    group.items.push(item);
  }
  const order = new Map(categories.map((c, i) => [c.id, i]));
  return [...groups.values()]
    .map((g) => ({ ...g, items: g.items.sort((a, b) => a.name.localeCompare(b.name, 'de')) }))
    .sort((a, b) => (a.category ? (order.get(a.category.id) ?? 0) : Infinity) - (b.category ? (order.get(b.category.id) ?? 0) : Infinity));
}

/**
 * „Artikel verwalten“ (Ansicht `?ansicht=artikel`): alle bekannten Artikel mit Suche, nach Kategorie.
 * Antippen = bearbeiten. „Auswählen“ = mehrere auf einmal vergessen.
 */
export function ItemManager({
  items,
  categories,
  stores,
  onBack,
  onEdit,
  onForget,
}: {
  items: readonly ItemRow[];
  categories: readonly CategoryRow[];
  stores: readonly StoreRow[];
  onBack: () => void;
  onEdit: (item: ItemRow) => void;
  onForget: (items: ItemRow[]) => void;
}) {
  const searchId = useId();
  const [query, setQuery] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const known = useMemo(() => knownItems(items), [items]);
  const storeNames = useMemo(() => new Map(stores.map((s) => [s.id, s.name])), [stores]);
  const filtered = useMemo(() => {
    const q = searchKey(query);
    return q ? known.filter((i) => searchKey(i.name).includes(q)) : known;
  }, [known, query]);
  const groups = useMemo(() => groupItems(filtered, categories), [filtered, categories]);
  const chosen = known.filter((i) => selected.has(i.id));

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  return (
    <div className="max-w-2xl">
      <Button variant="ghost" className="-ml-3 mb-2 text-muted-foreground" onClick={onBack}>
        <ArrowLeft />
        {t('shopping.categories.back')}
      </Button>
      <PageHeader
        notFirst
        title={t('shopping.items.title')}
        actions={
          !selecting && known.length ? (
            <Button variant="outline" onClick={() => setSelecting(true)}>
              <ListChecks />
              {t('shopping.items.select')}
            </Button>
          ) : null
        }
      />
      {selecting ? null : <p className="pb-4 text-muted-foreground">{t('shopping.items.hint')}</p>}

      {selecting ? (
        <div className="sticky top-0 z-10 -mx-4 mb-3 flex flex-wrap items-center gap-2 border-b border-border bg-background/95 px-4 pt-2 pb-3 backdrop-blur md:static md:mx-0 md:border-0 md:bg-transparent md:px-0 md:pt-0 md:backdrop-blur-none">
          <p className="min-w-0 flex-1 basis-40 font-semibold" aria-live="polite">
            {chosen.length ? t('shopping.select.count', { count: chosen.length }) : t('shopping.items.selectHint')}
          </p>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={stopSelecting}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={!chosen.length}
              onClick={() => {
                onForget(chosen);
                stopSelecting();
              }}
            >
              <Trash2 />
              {chosen.length ? t('shopping.items.forgetSelected', { count: chosen.length }) : t('shopping.items.forget')}
            </Button>
          </div>
        </div>
      ) : null}

      {known.length ? (
        <div className="relative pb-5">
          <label htmlFor={searchId} className="sr-only">
            {t('shopping.items.search')}
          </label>
          <Search aria-hidden className="pointer-events-none absolute top-3.5 left-3.5 size-5 text-muted-foreground" />
          <Input
            id={searchId}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('shopping.items.searchPlaceholder')}
            autoComplete="off"
            className="h-12 rounded-xl pl-11 text-base"
          />
          <p className="px-1 pt-2 text-sm text-muted-foreground" aria-live="polite">
            {t('shopping.items.count', { count: filtered.length })}
          </p>
        </div>
      ) : null}

      {!known.length ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-5 text-muted-foreground">{t('shopping.items.empty')}</p>
      ) : !filtered.length ? (
        <p className="text-muted-foreground">{t('shopping.items.noResults', { query: query.trim() })}</p>
      ) : (
        <div className="flex flex-col gap-5">
          {groups.map((group) => (
            <section key={group.key} aria-label={group.category?.name ?? t('catalog.category.none')}>
              <GroupTitle name={group.category?.name ?? t('catalog.category.none')} category={group.category} />
              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                {group.items.map((item) => {
                  const store = item.default_store_id ? storeNames.get(item.default_store_id) : undefined;
                  const amount = formatQuantity(item.default_quantity, item.default_unit);
                  const sub = (
                    <>
                      {item.is_favorite ? (
                        <span className="inline-flex items-center gap-1">
                          <Star aria-hidden className="size-3.5 fill-mod-shopping text-mod-shopping" />
                          {t('shopping.items.favorite')}
                        </span>
                      ) : null}
                      {store ? (
                        <span className="inline-flex items-center gap-1">
                          <Store aria-hidden className="size-3.5" />
                          {store}
                        </span>
                      ) : null}
                      {amount ? <span className="tabular-nums">{amount}</span> : null}
                    </>
                  );
                  const hasSub = item.is_favorite || Boolean(store) || Boolean(amount);
                  const text = (
                    <span className="min-w-0 flex-1">
                      <span className="block break-words">{item.name}</span>
                      {hasSub ? (
                        <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted-foreground">{sub}</span>
                      ) : null}
                    </span>
                  );
                  return (
                    <li key={item.id} className={selecting ? undefined : 'flex items-center'}>
                      {selecting ? (
                        <label
                          className={cn(
                            'flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2 transition-colors',
                            selected.has(item.id) && 'bg-primary/8',
                          )}
                        >
                          <Checkbox
                            checked={selected.has(item.id)}
                            onCheckedChange={() => toggle(item.id)}
                            aria-label={t('shopping.items.selectToggle', { name: item.name })}
                            className="rounded-full data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground"
                          />
                          <Thumbnail path={item.image_path} className="size-10" />
                          {text}
                        </label>
                      ) : (
                        <>
                          {/* Foto als eigener Knopf: Antippen vergrößert, ohne den Bearbeiten-Dialog zu öffnen */}
                          {item.image_path ? <ImageZoomButton path={item.image_path} name={item.name} className="ml-2" /> : null}
                          <button
                            type="button"
                            onClick={() => onEdit(item)}
                            aria-label={t('shopping.items.edit', { name: item.name })}
                            className={cn(
                              'flex min-h-12 min-w-0 flex-1 items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none',
                              item.image_path && 'pl-2',
                            )}
                          >
                            {text}
                          </button>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

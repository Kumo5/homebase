import { memo, type ReactNode, type Ref } from 'react';
import { Check, Sun } from 'lucide-react';
import { CategoryAvatar } from '@/shared/catalog/CategoryAvatar';
import { formatQuantity } from '@/shared/catalog/units';
import { t } from '@/shared/i18n';
import { sameFields } from '@/shared/lib/stable';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { HomeButton } from '@/shared/ui/home-button';
import { ListMotion } from '@/shared/ui/list-motion';
import type { EntryGroup, EntryView } from '../data/grouping';
import { ImageZoomButton } from '@/shared/files/ImageZoomButton';
import { EntryMeta, highlightClass } from './EntryRow';
import { HiddenHint } from './FilterBar';
import { useWakeLock } from './useWakeLock';

/**
 * Einkaufsmodus: nur abhaken. Große Zeilen (56 px), die ganze Zeile ist die Tippfläche, nach Kategorie in
 * Supermarkt-Reihenfolge; Abgehaktes rutscht nach unten. Der Bildschirm bleibt an, wo der Browser das kann.
 */
export function ShoppingMode({
  listName,
  groups,
  checked,
  onToggle,
  onFinish,
  onExit,
  filters,
  notice,
  hiddenOpen = 0,
  onResetFilter,
  motion,
  scope,
}: {
  listName: string;
  groups: EntryGroup[];
  checked: EntryView[];
  onToggle: (entry: EntryView, checked: boolean) => void;
  onFinish: () => void;
  onExit: () => void;
  /** Filter-Chips (Priorität, Geschäft) */
  filters?: ReactNode;
  /** Hinweis oben (z. B. Angebot „in den Vorrat legen“) */
  notice?: ReactNode;
  /** offene Einträge, die der Filter gerade ausblendet */
  hiddenOpen?: number;
  onResetFilter?: () => void;
  motion: Ref<ListMotion>;
  scope: string;
}) {
  const screenOn = useWakeLock(true);
  const open = groups.reduce((n, g) => n + g.entries.length, 0);
  const total = open + checked.length;

  return (
    <div className="flex flex-col gap-5">
      {/* Bleibt oben stehen und hat deshalb sein eigenes Haus-Symbol (AppShell blendet das andere aus) */}
      <header
        data-own-home
        className="sticky top-0 z-10 -mx-4 flex items-center gap-3 border-b border-border bg-background/95 pt-[calc(env(safe-area-inset-top)+var(--page-pad))] pr-4 pb-3 pl-2 backdrop-blur app:-mt-[calc(env(safe-area-inset-top)+var(--page-pad))] app:in-data-cloud:pr-14 sm:-mx-6 pc:static pc:mx-0 pc:border-0 pc:bg-transparent pc:p-0"
      >
        <HomeButton className="shrink-0 app:-mr-2" />
        <div className="min-w-0 flex-1">
          <h1 className="text-[22px] [overflow-wrap:anywhere] leading-tight font-bold">{listName}</h1>
          <p className="text-sm font-medium text-muted-foreground tabular-nums" aria-live="polite">
            {t('shopping.mode.progress', { done: checked.length, total })}
          </p>
        </div>
        <Button onClick={onExit}>{t('shopping.mode.done')}</Button>
      </header>

      <ListMotion ref={motion} scope={scope} className="flex flex-col gap-5">
        {screenOn ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Sun aria-hidden className="size-4" />
            {t('shopping.mode.screenOn')}
          </p>
        ) : null}

        {notice}
        {filters}
        {onResetFilter ? <HiddenHint hidden={hiddenOpen} onReset={onResetFilter} /> : null}

        {total === 0 && hiddenOpen === 0 ? <p className="text-muted-foreground">{t('shopping.empty.title')}</p> : null}

        {open === 0 && hiddenOpen > 0 ? (
          <p className="text-muted-foreground">{t('shopping.mode.filterDone')}</p>
        ) : null}

        {open === 0 && total > 0 && hiddenOpen === 0 ? (
          <div className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-card px-5 py-6">
            <h2 className="text-[19px] font-semibold">{t('shopping.mode.allDone')}</h2>
            <p className="text-muted-foreground">{t('shopping.mode.allDoneText')}</p>
            <Button onClick={onFinish}>{t('shopping.finish')}</Button>
          </div>
        ) : null}

        {groups.map((group) => {
          const title = group.category?.name ?? t('catalog.category.none');
          return (
            <section key={group.key} aria-label={title}>
              <h2 className="flex items-center gap-2 px-1 pb-2 text-sm font-semibold text-muted-foreground">
                <CategoryAvatar category={group.category} />
                {title}
              </h2>
              <ul data-motion-card className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
                {group.entries.map((entry) => (
                  <ModeRow key={entry.id} entry={entry} onToggle={onToggle} />
                ))}
              </ul>
            </section>
          );
        })}

        {checked.length ? (
          <section aria-label={t('shopping.checked.title', { count: checked.length })}>
            <h2 className="px-1 pb-2 text-sm font-semibold text-muted-foreground">
              {t('shopping.checked.title', { count: checked.length })}
            </h2>
            <ul data-motion-card className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card/60">
              {checked.map((entry) => (
                <ModeRow key={entry.id} entry={entry} onToggle={onToggle} />
              ))}
            </ul>
            {open > 0 ? (
              <Button data-motion="abschliessen" variant="outline" className="mt-3" onClick={onFinish}>
                {t('shopping.finish')}
              </Button>
            ) : null}
          </section>
        ) : null}
      </ListMotion>
    </div>
  );
}

type ModeRowProps = { entry: EntryView; onToggle: (entry: EntryView, checked: boolean) => void };

/** Zeichnet nur neu, wenn sich dieser Eintrag ändert (wie EntryRow) */
const ModeRow = memo(ModeRowContent, (a, b) => sameFields(a.entry, b.entry) && a.onToggle === b.onToggle);

function ModeRowContent({ entry, onToggle }: ModeRowProps) {
  const done = Boolean(entry.checked_at);
  const quantity = formatQuantity(entry.quantity, entry.unit);
  const imagePath = entry.item?.image_path ?? null;
  return (
    // Foto als eigener Knopf rechts daneben: Antippen vergrößert, ohne abzuhaken
    <li data-motion={entry.id} className={cn('flex items-center', highlightClass(entry))}>
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        onClick={() => onToggle(entry, !done)}
        className={cn(
          'flex min-h-14 min-w-0 flex-1 items-center gap-4 px-4 py-2.5 text-left transition-colors active:bg-muted focus-visible:bg-muted focus-visible:outline-none',
          highlightClass(entry) && 'pl-3',
        )}
      >
        <span
          aria-hidden
          data-check=""
          className={cn(
            'flex size-7 shrink-0 items-center justify-center rounded-[7px] border-[1.5px] transition-colors duration-150 motion-reduce:transition-none',
            done ? 'border-mod-shopping bg-mod-shopping text-on-accent' : 'border-input',
          )}
        >
          {done ? <Check className="size-4.5" strokeWidth={2.5} /> : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block text-[17px] break-words', done && 'text-muted-foreground line-through decoration-1')}>
            {entry.name}
          </span>
          <EntryMeta entry={entry} checked={done} />
          {entry.note ? <span className="block text-sm break-words text-muted-foreground">{entry.note}</span> : null}
        </span>
        {quantity ? <span className="shrink-0 font-medium text-muted-foreground tabular-nums">{quantity}</span> : null}
      </button>
      {imagePath ? <ImageZoomButton path={imagePath} name={entry.name} className="mr-2" /> : null}
    </li>
  );
}

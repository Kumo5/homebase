import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Lock, Search, X } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { accentClasses } from '@/shared/modules/accent';
import type { ModuleManifest } from '@/shared/modules/types';
import { markWords, searchWords, snippetOf } from '@/shared/search/match';
import { SEARCH_PATH, type SearchEntry } from '@/shared/search/types';
import { useSearch, useSearchAreas, type HitGroup } from '@/shared/search/useSearch';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { ModuleIcon } from '@/shared/ui/module-icon';

/** So viele Treffer zeigt jeder Bereich zuerst */
const FIRST = 3;
/** So lange nach dem letzten Buchstaben steht die Eingabe in der Adresse (Safari erlaubt nur 100 Änderungen in 30 Sekunden) */
const ADDRESS_DELAY_MS = 400;

type Remembered = { expanded?: string[]; scroll?: number } | null;

/**
 * Steht der Browser wirklich noch bei der Suche? Beim Wechsel bleibt diese Seite stehen, bis die nächste geladen ist, und
 * über ihr kann ein Blatt offen sein. Dann gehört der Verlaufsschritt schon jemand anderem.
 */
const isHere = () => window.location.hash.slice(1).split('?')[0] === SEARCH_PATH;
const isCovered = () => Boolean((window.history.state as { usr?: { overlay?: unknown } | null } | null)?.usr?.overlay);

/**
 * Globale Suche. Die Eingabe steht in der Adresse (`?q=`), Aufgeklapptes und die Stelle auf der Seite im Verlauf: Wer einen
 * Treffer öffnet und zurückgeht, steht wieder genau dort.
 */
export default function SearchPage() {
  const { householdId } = useData();
  // Beim Haushaltswechsel beginnt die Seite frisch
  return <SearchContent key={householdId} />;
}

function SearchContent() {
  const { householdId, households } = useData();
  const location = useLocation();
  const navigate = useNavigate();
  const remembered = location.state as Remembered;
  const inAddress = new URLSearchParams(location.search).get('q') ?? '';
  const [query, setQuery] = useState(inAddress);
  const [expanded, setExpanded] = useState<readonly string[]>(remembered?.expanded ?? []);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const written = useRef(inAddress);

  const words = useMemo(() => searchWords(query), [query]);
  const groups = useSearch(query);
  const areas = useSearchAreas();
  const household = households.find((h) => h.id === householdId)?.name ?? '';

  /** Eingabe (und was sonst gemerkt wird) in den jetzigen Verlaufsschritt schreiben */
  const remember = (text: string, state: Remembered) => {
    window.clearTimeout(timer.current);
    if (!isHere() || isCovered()) return;
    written.current = text;
    void navigate({ pathname: SEARCH_PATH, search: text ? `?${new URLSearchParams({ q: text })}` : '' }, { replace: true, state });
  };
  const type = (text: string) => {
    setQuery(text);
    setExpanded([]);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => remember(text, null), ADDRESS_DELAY_MS);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Von außen geändert (Tipp auf „Suche“, Zurück-Taste)
  useEffect(() => {
    if (written.current === inAddress) return;
    window.clearTimeout(timer.current);
    written.current = inAddress;
    setQuery(inAddress);
    setExpanded(remembered?.expanded ?? []);
  }, [inAddress, remembered]);

  // Leer geöffnet: gleich lostippen. Mit Treffern (zurück aus einem Eintrag) bliebe sonst die Tastatur davor
  useEffect(() => {
    if (!inAddress) input.current?.focus({ preventScroll: true });
  }, [location.key, inAddress]);

  // Zurück aus einem Treffer: wieder an dieselbe Stelle, sobald die Treffer da sind
  const place = useRef(remembered?.scroll ?? 0);
  const ready = groups !== undefined;
  useLayoutEffect(() => {
    if (!ready || !place.current) return;
    window.scrollTo(0, place.current);
    place.current = 0;
  }, [ready]);
  // Der geöffnete Bereich beginnt oben und nicht dort, wohin man hier gerollt war
  useLayoutEffect(() => () => window.scrollTo(0, 0), []);

  const total = (groups ?? []).reduce((sum, group) => sum + group.hits.length, 0);
  const names = areas.map((m) => t(m.title));
  const list = names.length > 1 ? t('search.and', { list: names.slice(0, -1).join(', '), last: names.at(-1)! }) : (names[0] ?? '');

  return (
    <div className="max-w-4xl">
      <h1 className="sr-only">{t('search.title')}</h1>
      {/* Handy: rechts bleibt Platz für das Sync-Symbol */}
      <div role="search" className="flex items-center gap-1 pb-5 max-md:-mt-4 max-md:-ml-2 max-md:pr-9 md:max-w-xl">
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 text-muted-foreground md:hidden"
          aria-label={t('search.back')}
          onClick={() => ((window.history.state as { idx?: number } | null)?.idx ? void navigate(-1) : void navigate('/', { replace: true }))}
        >
          <ArrowLeft aria-hidden />
        </Button>
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={input}
            data-global-search
            value={query}
            onChange={(event) => type(event.target.value)}
            onKeyDown={(event) => {
              // Bei der Suche ändert Enter nichts, schließt am Handy aber die Tastatur
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
              if (event.key === 'Escape' && query) type('');
            }}
            placeholder={t('search.placeholder')}
            aria-label={t('search.placeholder')}
            autoComplete="off"
            enterKeyHint="search"
            maxLength={100}
            className="h-12 rounded-xl pr-12 pl-11 text-base"
          />
          {query ? (
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-0.5 right-0.5 text-muted-foreground"
              aria-label={t('search.clear')}
              onClick={() => {
                type('');
                input.current?.focus();
              }}
            >
              <X aria-hidden />
            </Button>
          ) : null}
        </div>
      </div>

      <p role="status" className="sr-only">
        {words.length && groups && total ? (total === 1 ? t('search.count.one') : t('search.count.many', { count: total })) : ''}
      </p>
      {!words.length ? (
        <p className="max-w-xl text-muted-foreground">{list ? t('search.hint', { areas: list, household }) : t('search.hint.none')}</p>
      ) : !groups ? (
        <div className="h-40" aria-busy="true" />
      ) : total ? (
        <div className="grid items-start gap-x-5 gap-y-5 lg:grid-cols-2">
          {groups.map((group) => (
            <Group
              key={group.module.id}
              group={group}
              words={words}
              all={expanded.includes(group.module.id)}
              onExpand={() => {
                const next = [...expanded, group.module.id];
                setExpanded(next);
                remember(query, { expanded: next });
              }}
              onOpen={() => remember(query, { expanded: [...expanded], scroll: window.scrollY })}
            />
          ))}
        </div>
      ) : (
        <div role="status" className="px-4 py-10 text-center text-muted-foreground">
          <p className="pb-1 text-[17px] font-semibold text-foreground [overflow-wrap:anywhere]">{t('search.empty.title', { query: query.trim() })}</p>
          <p>{t('search.empty.text', { household })}</p>
        </div>
      )}
    </div>
  );
}

function Group({ group, words, all, onExpand, onOpen }: { group: HitGroup; words: string[]; all: boolean; onExpand: () => void; onOpen: () => void }) {
  const { module, hits } = group;
  const shown = all ? hits : hits.slice(0, FIRST);
  const list = useRef<HTMLUListElement>(null);
  // Der Knopf „Alle … anzeigen“ verschwindet: Der Fokus geht auf den ersten neuen Treffer
  const pressed = useRef(false);
  useEffect(() => {
    if (!all || !pressed.current) return;
    pressed.current = false;
    list.current?.querySelectorAll('a')[FIRST]?.focus({ preventScroll: true });
  }, [all]);
  return (
    <section aria-labelledby={`search-${module.id}`} className="min-w-0">
      <h2 id={`search-${module.id}`} className="flex items-center gap-2.5 px-0.5 pb-2 font-semibold">
        <ModuleIcon icon={module.icon} accent={module.accent} size="sm" />
        {t(module.title)}
      </h2>
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <ul ref={list} className="divide-y divide-border">
          {shown.map((hit) => (
            <li key={hit.id}>
              <HitLink entry={hit} words={words} accent={module.accent} onOpen={onOpen} />
            </li>
          ))}
        </ul>
        {hits.length > shown.length ? (
          <button
            type="button"
            onClick={() => {
              pressed.current = true;
              onExpand();
            }}
            className="min-h-12 w-full border-t border-border px-4 text-left font-semibold text-primary outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
          >
            {t('search.more', { count: hits.length })}
          </button>
        ) : null}
      </div>
    </section>
  );
}

function HitLink({ entry, words, accent, onOpen }: { entry: SearchEntry; words: string[]; accent: ModuleManifest['accent']; onOpen: () => void }) {
  const snippet = useMemo(() => snippetOf(entry, words), [entry, words]);
  const mark = (text: string) =>
    markWords(text, words).map((part, i) =>
      part.hit ? (
        <mark key={i} className={cn('rounded-[3px] text-inherit', accentClasses[accent].mark)}>
          {part.text}
        </mark>
      ) : (
        part.text
      ),
    );
  const teaser = snippet ? null : entry.teaser;
  const detailSearched = entry.fields?.some((field) => field.shown);
  return (
    <Link
      to={entry.to}
      state={entry.state}
      onClick={(event) => {
        // In einem neuen Tab geöffnet: Diese Seite bleibt, wie sie ist
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        // Doppeltipp: Der erste Tipp ist schon unterwegs
        if (isHere()) onOpen();
        else event.preventDefault();
      }}
      className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
    >
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="block">{mark(entry.title)}</span>
        {entry.detail ? <span className="block text-sm text-muted-foreground">{detailSearched ? mark(entry.detail) : entry.detail}</span> : null}
        {teaser ? <span className="line-clamp-2 text-sm text-muted-foreground">{teaser}</span> : null}
        {snippet ? (
          <span className="block text-sm text-muted-foreground">
            {snippet.text === null ? (
              t('search.secret')
            ) : (
              <>
                {snippet.label ? `${snippet.label}: ` : null}
                {mark(snippet.text)}
              </>
            )}
          </span>
        ) : null}
        {entry.isPrivate ? (
          <span className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
            <Lock aria-hidden className="size-3.5 shrink-0" />
            {t('search.private')}
          </span>
        ) : null}
      </span>
      {entry.trailing ? <span className="shrink-0 text-[15px] font-medium tabular-nums">{entry.trailing}</span> : null}
      <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
    </Link>
  );
}

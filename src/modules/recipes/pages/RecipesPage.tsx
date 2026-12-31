import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { Check, CookingPot, Plus, Search, UtensilsCrossed, X } from 'lucide-react';
import { selectClass } from '@/shared/catalog/ItemFields';
import { resolveMergedItem } from '@/shared/catalog/repository';
import { reportError } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { isDay, mondayOf } from '@/shared/lib/days';
import { useIsWidePc } from '@/shared/lib/useMediaQuery';
import { useToday } from '@/shared/lib/useToday';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { takeShared } from '@/shared/pwa/shareTarget';
import { BackButton } from '@/shared/ui/back-button';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { notify } from '@/shared/ui/notify';
import { PageHeader } from '@/shared/ui/page-header';
import { ReadOnlyNotice } from '@/shared/ui/read-only-notice';
import { CanCook } from '../components/CanCook';
import { CookMode } from '../components/CookMode';
import { NewRecipeSheet } from '../components/NewRecipeSheet';
import { RecipeDetail } from '../components/RecipeDetail';
import { RecipeEditor } from '../components/RecipeEditor';
import { RecipeList } from '../components/RecipeList';
import { useCook, type Cook } from '../components/useCook';
import { WeekPlan } from '../components/WeekPlan';
import { hasStock } from '../data/cook';
import { draftKey, keepDraft, keptDraft, type RecipeDraft } from '../data/draft';
import { showError, useKitchen } from '../data/hooks';
import { dishes, type Kitchen } from '../data/kitchen';
import { deleteRecipe, restoreRecipe } from '../data/repository';
import { rememberRecipe } from '../data/recent';
import type { RecipeRow } from '../data/tables';
import { stepsOf } from '../data/text';

export default function RecipesPage() {
  const { householdId } = useData();
  // Beim Haushaltswechsel beginnt die Seite frisch
  return <Recipes key={householdId} />;
}

/** Hält „Gekocht“ mit seinen Blättern fest, während darin vom Kochmodus zum Rezept gewechselt wird */
function Recipes() {
  const kitchen = useKitchen();
  const today = useToday();
  const cook = useCook(kitchen, today);
  return (
    <>
      <RecipesContent kitchen={kitchen} today={today} cook={cook} />
      {cook.element}
    </>
  );
}

/** Titel, Zutaten und Stichwörter; jedes Wort muss vorkommen */
function searchRecipes(kitchen: Kitchen, query: string): RecipeRow[] {
  const words = query.toLowerCase().split(/\s+/).map((w) => w.replace(/^#/, '')).filter(Boolean);
  return kitchen.recipes.filter((recipe) => {
    const names = (kitchen.ingredients.get(recipe.id) ?? []).map((i) => kitchen.items.get(resolveMergedItem(i.item_id, kitchen.items))?.name ?? '');
    const text = [recipe.title, ...names, ...recipe.tags].join('\n').toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/**
 * Adressen: `?rezept=<id>` lesen, `&modus=bearbeiten` ändern, `&modus=neu` neu (die ID steht dann schon fest), `&modus=kochen`,
 * `?ansicht=woche` Wochenplan (`&woche=<Tag>`, sonst diese Woche),
 * `?stichwort=<tag>` Filter, einmalig `?neu=rezept` (Plus) und `?neu=geteilt` (Teilen-Menü). Am PC ab 1024 px stehen Liste und Rezept nebeneinander.
 */
function RecipesContent({ kitchen, today, cook }: { kitchen: Kitchen | undefined; today: string; cook: Cook }) {
  const { db, userId, householdId, households, canWrite } = useData();
  const wide = useIsWidePc();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  const [query, setQuery] = useState('');
  const [starting, setStarting] = useState(false);
  /** „Was kann ich kochen?“ statt der Liste */
  const [cookable, setCookable] = useState(false);

  const id = params.get('rezept');
  const mode = params.get('modus');
  const wantsNew = params.get('neu') !== null;
  const wantsShared = params.get('neu') === 'geteilt';
  const [shared, setShared] = useState<string | null>(null);
  const editing = canWrite && (mode === 'neu' || mode === 'bearbeiten');
  const newKey = draftKey({ userId, householdId }, null);

  useEffect(() => {
    if (!wantsNew) return;
    const text = wantsShared ? takeShared() : null;
    if (canWrite && (text || !wantsShared)) {
      setShared(text);
      setStarting(true);
    } else if (text) notify.important(t('recipes.share.guest'));
    setParams({}, { replace: true });
  }, [wantsNew, wantsShared, canWrite, setParams]);

  // Selbst gelöscht: Führt die Zurück-Taste noch dorthin, geht es gleich in die Übersicht
  const retired = useRef(new Set<string>());
  const isRetired = Boolean(id && kitchen && retired.current.has(id) && !kitchen.recipes.some((r) => r.id === id));
  useEffect(() => {
    if (isRetired) setParams({}, { replace: true });
  }, [isRetired, setParams]);

  // Ein Rezept beginnt oben; zurück in der Übersicht steht man wieder da, wo man war
  const listScroll = useRef(0);
  const shown = useRef<string | null>(null);
  const place = id ? `${id} ${mode ?? ''}` : null;
  useEffect(() => {
    if (!kitchen || shown.current === place) return;
    window.scrollTo(0, place ? 0 : listScroll.current);
    shown.current = place;
  }, [place, kitchen]);
  useEffect(() => {
    if (id) return;
    const remember = () => {
      if (!shown.current) listScroll.current = window.scrollY;
    };
    window.addEventListener('scroll', remember, { passive: true });
    return () => window.removeEventListener('scroll', remember);
  }, [id]);

  // Löscht jemand anders das Rezept, während es hier bearbeitet wird, bleibt das Formular mit dem Getippten stehen
  const lastEdited = useRef<RecipeRow | null>(null);
  const found = kitchen?.recipes.find((r) => r.id === id) ?? null;
  if (found && mode === 'bearbeiten') lastEdited.current = found;
  const edited = found ?? (lastEdited.current?.id === id ? lastEdited.current : null);

  // Für die Kachel auf der Startseite, nur auf diesem Gerät
  const viewed = found && !editing ? found.id : null;
  useEffect(() => {
    if (viewed) rememberRecipe(db, householdId, viewed).catch((error: unknown) => reportError(error, 'Zuletzt angesehen merken'));
  }, [db, householdId, viewed]);

  if (!kitchen || wantsNew || isRetired) return <LoadingScreen label={t('module.recipes')} />;

  if (id && editing && (mode === 'neu' || edited)) {
    return (
      <RecipeEditor
        key={id}
        id={id}
        // Text schon gespeichert, nur das Foto fehlte: Die Adresse sagt noch „neu“, das Rezept gibt es aber
        recipe={mode === 'neu' ? found : edited}
        kitchen={kitchen}
        onDone={(savedId) => {
          if (from === 'lesen') void navigate(-1);
          else if (savedId || mode === 'bearbeiten') setParams({ rezept: savedId ?? id }, { replace: true, state: { from } });
          else if (from === 'liste') void navigate(-1);
          else setParams({}, { replace: true });
        }}
      />
    );
  }

  if (found && mode === 'kochen' && stepsOf(found.instructions).length) {
    return (
      <CookMode
        key={found.id}
        recipe={found}
        kitchen={kitchen}
        today={today}
        cook={cook}
        onClose={() => (from === 'lesen' ? void navigate(-1) : setParams({ rezept: found.id }, { replace: true }))}
      />
    );
  }

  function start(draft: RecipeDraft | null) {
    keepDraft(newKey, draft ? { draft, image: { kind: 'keep' }, fresh: true } : null);
    openNew();
  }
  function openNew() {
    setStarting(false);
    setParams({ rezept: crypto.randomUUID(), modus: 'neu' }, { state: { from: 'liste' } });
  }

  async function remove(recipe: RecipeRow) {
    retired.current.add(recipe.id);
    try {
      await deleteRecipe(db, recipe.id);
    } catch (error) {
      retired.current.delete(recipe.id);
      showError(error, 'Rezept löschen');
      return;
    }
    setParams({}, { replace: true });
    notify.undo(t('recipes.deleted', { title: recipe.title }), () => {
      restoreRecipe(db, recipe.id).catch((e: unknown) => showError(e, 'Rezept wiederherstellen'));
    });
  }

  const waiting = dishes(kitchen, today).filter((m) => !m.planned_on);
  const canCook = kitchen.recipes.length > 0 && hasStock(kitchen, today);
  const asksCookable = canCook && cookable;
  const tags = [...new Set(kitchen.recipes.flatMap((r) => r.tags))].sort((a, b) => a.localeCompare(b, 'de'));
  const wantedTag = params.get('stichwort');
  const tag = tags.find((name) => name.toLowerCase() === wantedTag?.toLowerCase()) ?? null;
  const search = query.trim();
  // Gesucht wird in allen Rezepten, unabhängig vom Filter
  const listed = search ? searchRecipes(kitchen, search) : tag ? kitchen.recipes.filter((r) => r.tags.includes(tag)) : kitchen.recipes;

  const detail = found ? (
    <RecipeDetail
      key={found.id}
      recipe={found}
      kitchen={kitchen}
      today={today}
      notFirst={!wide}
      cook={cook}
      onCook={() => setParams({ rezept: found.id, modus: 'kochen' }, { state: { from: 'lesen' } })}
      onEdit={() => setParams({ rezept: found.id, modus: 'bearbeiten' }, { state: { from: 'lesen' } })}
      onDelete={() => void remove(found)}
      onTag={(next) => setParams({ stichwort: next, ...(wide ? { rezept: found.id } : {}) })}
    />
  ) : id ? (
    <p role="status" className="rounded-xl bg-muted px-4 py-3 text-muted-foreground">
      {t('recipes.error.gone')}
    </p>
  ) : null;

  if (id && !wide) {
    return (
      <>
        <BackButton onClick={() => (from === 'liste' || from === 'suche' || from === 'woche' ? void navigate(-1) : setParams({}, { replace: true }))}>
          {t(from === 'suche' ? 'recipes.back.search' : from === 'woche' ? 'recipes.tab.week' : 'recipes.back')}
        </BackButton>
        {detail}
      </>
    );
  }

  const guestNotice = !canWrite ? <ReadOnlyNotice householdName={households.find((h) => h.id === householdId)?.name ?? ''} /> : null;
  const week = !id && params.get('ansicht') === 'woche';
  const wantedWeek = params.get('woche');
  const monday = mondayOf(isDay(wantedWeek) ? wantedWeek : today);
  const showWeek = (next: string) => setParams({ ansicht: 'woche', ...(next === mondayOf(today) ? {} : { woche: next }) }, { replace: true });
  const tabs = <Tabs week={week} onChange={(next) => (next ? showWeek(monday) : setParams({}, { replace: true }))} />;

  if (week) {
    return (
      <>
        <PageHeader title={t('module.recipes')} />
        <div className="flex flex-col gap-4 pc:max-w-3xl">
          {tabs}
          {guestNotice}
          <WeekPlan kitchen={kitchen} today={today} monday={monday} cook={cook} onWeek={showWeek} />
        </div>
      </>
    );
  }

  const cookableList = (
    <div className="flex min-w-0 flex-col gap-4">
      <Button variant="outline" size="lg" onClick={() => setCookable(false)}>
        <X aria-hidden />
        {t('recipes.can.close')}
      </Button>
      <CanCook kitchen={kitchen} today={today} activeId={id} replace={wide} />
    </div>
  );
  const list = asksCookable ? cookableList : (
    <div className="flex min-w-0 flex-col gap-4">
      {guestNotice}
      {canCook && !search ? (
        <Button variant="outline" size="lg" onClick={() => setCookable(true)}>
          <CookingPot aria-hidden className="text-mod-recipes" />
          {t('recipes.can')}
        </Button>
      ) : null}
      {kitchen.recipes.length ? <SearchField value={query} onChange={setQuery} /> : null}
      {tags.length && !search ? (
        <TagFilter tags={tags} active={tag} onChange={(next) => setParams({ ...(next ? { stichwort: next } : {}), ...(id ? { rezept: id } : {}) }, { replace: true })} />
      ) : null}
      {waiting.length && !search && !tag ? (
        <RecipeList title={t('recipes.planned')} recipes={waiting.map((m) => ({ recipe: m.recipe, servings: m.servings ?? m.recipe.servings }))} kitchen={kitchen} activeId={id} replace={wide} />
      ) : null}
      {listed.length ? (
        <RecipeList title={waiting.length && !search && !tag ? t('recipes.all') : null} recipes={listed.map((recipe) => ({ recipe }))} kitchen={kitchen} activeId={id} replace={wide} />
      ) : null}
      {!kitchen.recipes.length ? (
        <EmptyState icon={UtensilsCrossed} accent="recipes" title={t('recipes.first.title')} text={t(canWrite ? 'recipes.first.text' : 'guest.emptyText')} />
      ) : !listed.length ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-muted px-4 py-3" role="status">
          <p className="flex-1 basis-48 text-muted-foreground">{t('recipes.search.nothing', { query: search })}</p>
          <Button variant="ghost" className="-mr-2" onClick={() => setQuery('')}>
            {t('recipes.search.clear')}
          </Button>
        </div>
      ) : null}
    </div>
  );

  return (
    <>
      <PageHeader
        title={t('module.recipes')}
        actions={
          canWrite ? (
            <Button
              onClick={() => {
                setShared(null);
                setStarting(true);
              }}
            >
              <Plus />
              {t('recipes.new')}
            </Button>
          ) : undefined
        }
      />
      <div className="pb-4 pc:max-w-3xl">{tabs}</div>
      {wide && kitchen.recipes.length ? (
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-start gap-8">
          {list}
          {detail ?? <p className="rounded-2xl border border-dashed border-border px-5 py-8 text-center text-muted-foreground">{t('recipes.pick')}</p>}
        </div>
      ) : (
        <div className="pc:max-w-3xl">{list}</div>
      )}
      <NewRecipeSheet open={starting} onClose={() => setStarting(false)} shared={shared} unfinished={keptDraft(newKey)?.draft.title ?? null} onContinue={openNew} onStart={start} />
    </>
  );
}

function Tabs({ week, onChange }: { week: boolean; onChange: (week: boolean) => void }) {
  return (
    <div role="group" aria-label={t('recipes.tab.label')} className="flex border-b border-border">
      {[false, true].map((tab) => (
        <button
          key={String(tab)}
          type="button"
          aria-pressed={week === tab}
          onClick={() => onChange(tab)}
          className={cn(
            'min-h-12 flex-1 rounded-t-lg border-b-3 px-3 transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset pc:flex-none',
            week === tab ? 'border-mod-recipes font-semibold' : 'border-transparent font-medium text-muted-foreground hover:text-foreground',
          )}
        >
          {t(tab ? 'recipes.tab.week' : 'recipes.tab.recipes')}
        </button>
      ))}
    </div>
  );
}

function SearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-mod-recipes" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={t('recipes.search.label')}
        placeholder={t('recipes.search.placeholder')}
        enterKeyHint="search"
        className={cn(selectClass, 'pr-11 pl-11 [&::-webkit-search-cancel-button]:hidden')}
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={t('recipes.search.clear')}
          className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <X aria-hidden className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

function TagFilter({ tags, active, onChange }: { tags: string[]; active: string | null; onChange: (tag: string | null) => void }) {
  return (
    <div
      role="group"
      aria-label={t('recipes.filter.label')}
      className="-mx-4 scrollbar-none flex items-center gap-2 overflow-x-auto px-4 pb-1 pc:mx-0 pc:flex-wrap pc:px-0"
    >
      {[null, ...tags].map((tag) => (
        <button
          key={tag ?? ''}
          type="button"
          aria-pressed={active === tag}
          onClick={() => onChange(tag)}
          className={cn(
            'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[15px] font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
            active === tag ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:bg-muted',
          )}
        >
          {active === tag ? <Check aria-hidden className="size-4" /> : null}
          {tag ?? t('recipes.filter.all')}
        </button>
      ))}
    </div>
  );
}

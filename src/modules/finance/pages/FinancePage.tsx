import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Info, Plus, Users, Wallet } from 'lucide-react';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useFadeOnChange } from '@/shared/lib/motion';
import { useIsWidePc } from '@/shared/lib/useMediaQuery';
import { useToday } from '@/shared/lib/useToday';
import { cn } from '@/shared/lib/utils';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { GestureZone } from '@/shared/ui/gesture-zone';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { notify } from '@/shared/ui/notify';
import { PageHeader } from '@/shared/ui/page-header';
import { CategoryChart } from '../components/Charts';
import { EntryList, NoticeList } from '../components/EntryList';
import { FinanceSheet, type SheetTarget } from '../components/FinanceSheet';
import { FinanceTabs } from '../components/FinanceTabs';
import { EyeButton } from '../components/Money';
import { OnceList } from '../components/OnceList';
import { MonthSwitch, Overview } from '../components/Overview';
import { PotSwitch } from '../components/PotSwitch';
import { viewOf, VIEWS, type View } from '../components/views';
import { monthOf, type Pot } from '../data/finance';
import { useFinance } from '../data/hooks';
import { createEntry, deleteEntry, restoreEntry, updateEntry, type FinanceInput } from '../data/repository';
import type { FinanceRow } from '../data/tables';

const ADDRESS: Record<View, string> = { income: 'einnahmen', expense: 'fixkosten', budget: 'budgets', once: 'einmalig', notice: 'fristen' };

function showError(error: unknown, context: string) {
  reportError(error, context);
  notify.error(toUserMessage(error));
}

/**
 * Finanzen: oben Monat und „Frei verfügbar“, darunter fünf Reiter. Adresse: `topf=alle` = der gemeinsame Topf,
 * `ansicht=einnahmen|fixkosten|budgets|einmalig|fristen` = der Reiter, einmalig `eintrag=<id>` und `neu=eintrag`.
 */
export default function FinancePage() {
  const { householdId } = useData();
  // Beim Haushaltswechsel beginnt die Seite frisch
  return <FinanceContent key={householdId} />;
}

function FinanceContent() {
  const { db, userId, householdId, households } = useData();
  const ctx = { userId, householdId };
  const data = useFinance();
  const today = useToday();
  const { layout, change } = useLayout();
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const wide = useIsWidePc();
  // Vergangene Monate gibt es nicht; steht die Seite über den Monatswechsel offen, rückt sie mit
  const [chosen, setChosen] = useState(monthOf(today));
  const month = chosen > today ? chosen : monthOf(today);

  const pot: Pot = params.get('topf') === 'alle' && !data?.personal ? 'household' : 'private';
  const wanted = params.get('ansicht');
  const view: View = VIEWS.find((v) => ADDRESS[v] === wanted) ?? 'expense';
  const potRef = useFadeOnChange<HTMLDivElement>(pot);
  const listRef = useFadeOnChange<HTMLDivElement>(month);
  const tabsRef = useRef<HTMLDivElement>(null);
  const entries = useMemo(
    () => (data?.entries ?? []).filter((e) => data?.personal || e.visibility === pot),
    [data, pot],
  );

  const show = (next: Pot, tab = view) =>
    setParams(new URLSearchParams({ ...(next === 'household' ? { topf: 'alle' } : {}), ansicht: ADDRESS[tab] }), { replace: true });

  const place = VIEWS.indexOf(view);
  const swipe = {
    can: (step: 1 | -1) => VIEWS[place + step] !== undefined,
    go: (step: 1 | -1) => {
      // Weit unten gewischt: Der neue Reiter beginnt oben
      tabsRef.current?.scrollIntoView({ block: 'nearest' });
      show(pot, VIEWS[place + step]);
    },
  };

  const openId = params.get('eintrag');
  const wantsNew = params.get('neu') === 'eintrag';
  useEffect(() => {
    if (!data || (!openId && !wantsNew)) return;
    const row = openId ? data.entries.find((e) => e.id === openId) : undefined;
    if (row) setSheet({ row, kind: row.kind });
    else if (wantsNew) setSheet({ row: null, kind: 'expense' });
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('eintrag');
        next.delete('neu');
        if (row) next.set('ansicht', ADDRESS[viewOf(row)]);
        if (row?.visibility === 'household' && !data.personal) next.set('topf', 'alle');
        return next;
      },
      { replace: true },
    );
  }, [data, openId, wantsNew, setParams]);

  if (!data) return <LoadingScreen label={t('module.finance')} />;

  const open = (row: FinanceRow) => setSheet({ row, kind: row.kind });
  const add = () => setSheet({ row: null, kind: view === 'once' || view === 'notice' ? 'expense' : view, once: view === 'once' });

  async function save(input: FinanceInput, base: FinanceInput | null) {
    if (!sheet) return;
    try {
      const saved = sheet.row && base ? await updateEntry(db, ctx, sheet.row.id, input, base) : await createEntry(db, ctx, input);
      setSheet(null);
      // Neues ist immer erst privat, und beim Umstellen wandert der Eintrag: dorthin mitgehen, sonst wirkt er verschwunden
      const nextPot = data?.personal ? pot : saved.visibility;
      // Ebenso der Reiter; bei den Fristen bleibt man, solange der Eintrag dort steht
      const nextView = view === 'notice' && saved.cancel_by ? view : viewOf(saved);
      if (nextPot !== pot || nextView !== view) show(nextPot, nextView);
    } catch (error) {
      showError(error, 'Finanzen speichern');
    }
  }

  async function remove(row: FinanceRow) {
    try {
      await deleteEntry(db, ctx, row.id);
      setSheet(null);
      notify.undo(t('finance.deleted', { title: row.title }), () => {
        restoreEntry(db, row.id).catch((e: unknown) => showError(e, 'Finanzen wiederherstellen'));
      });
    } catch (error) {
      showError(error, 'Finanzen löschen');
    }
  }

  const addButton = (className: string) => (
    <Button onClick={add} className={className}>
      <Plus />
      {t('finance.new')}
    </Button>
  );
  const shared = { entries, today, month, onOpen: open };

  return (
    <>
      <PageHeader
        title={t('module.finance')}
        topActions
        actions={
          <>
            <EyeButton />
            {addButton('app:hidden')}
          </>
        }
      />
      <div ref={potRef} className={cn('flex flex-col gap-4 app:pb-16', !wide && 'pc:max-w-3xl')}>
        {data.personal ? null : (
          <PotSwitch value={pot} onChange={(next) => show(next)} label={t('finance.pot.label')} className="w-full max-w-md" />
        )}
        {!entries.length ? (
          <EmptyState icon={Wallet} accent="finance" title={t('finance.empty.title')} text={t(`finance.empty.${pot}`)} />
        ) : (
          <div className={cn(wide ? 'grid grid-cols-[2fr_3fr] items-start gap-6' : 'flex flex-col gap-4')}>
            <div className="flex min-w-0 flex-col gap-4">
              <MonthSwitch month={month} today={today} onChange={setChosen} />
              <Overview {...shared} withBudgets={layout.financeBudgets} onBudgets={(on) => change(() => ({ financeBudgets: on }))} />
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              <div ref={tabsRef} className="scroll-mt-[calc(env(safe-area-inset-top)+3.5rem)]">
                <FinanceTabs active={view} onChange={(tab) => show(pot, tab)} />
              </div>
              <GestureZone start={String(place)} swipe={swipe} pinch={null} className="app:min-h-[40dvh]">
                <div ref={listRef} className="flex flex-col gap-4">
                  {view === 'once' ? (
                    <OnceList {...shared} />
                  ) : view === 'notice' ? (
                    <NoticeList entries={entries} today={today} onOpen={open} />
                  ) : (
                    <EntryList key={view} kind={view} {...shared} />
                  )}
                  {view === 'expense' ? <CategoryChart entries={entries} month={month} /> : null}
                  {view === 'budget' ? (
                    <p className="flex gap-3 px-1 text-[15px] text-muted-foreground">
                      <Info aria-hidden className="mt-0.5 size-5 shrink-0" />
                      {t('finance.budget.note')}
                    </p>
                  ) : null}
                </div>
              </GestureZone>
            </div>
          </div>
        )}
        {pot === 'household' && !data.personal ? (
          <p className="flex pc:max-w-3xl gap-3 px-1 text-[15px] text-muted-foreground">
            <Users aria-hidden className="mt-0.5 size-5 shrink-0" />
            {t('finance.pot.householdNote', { name: households.find((h) => h.id === householdId)?.name ?? '' })}
          </p>
        ) : null}
      </div>

      {/* Handy und iPad: schwebend unten rechts */}
      {addButton('fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+20px)] z-30 h-13 rounded-2xl px-5 shadow-float pc:hidden')}

      <FinanceSheet
        target={sheet}
        onClose={() => setSheet(null)}
        today={today}
        userId={userId}
        entries={data.entries}
        personal={data.personal}
        onSave={save}
        onDelete={(row) => void remove(row)}
      />
    </>
  );
}

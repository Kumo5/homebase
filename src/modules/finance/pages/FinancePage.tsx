import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ArrowLeft, Plus, Users, Wallet } from 'lucide-react';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useFadeOnChange } from '@/shared/lib/motion';
import { useMediaQuery } from '@/shared/lib/useMediaQuery';
import { useToday } from '@/shared/lib/useToday';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { notify } from '@/shared/ui/notify';
import { PageHeader } from '@/shared/ui/page-header';
import { EntryList } from '../components/EntryList';
import { FinanceSheet, type SheetTarget } from '../components/FinanceSheet';
import { EyeButton, WithMoney } from '../components/Money';
import { Overview } from '../components/Overview';
import { PotSwitch } from '../components/PotSwitch';
import { monthOf, summary, type Kind, type Pot } from '../data/finance';
import { useFinance } from '../data/hooks';
import { createEntry, deleteEntry, restoreEntry, updateEntry, type FinanceInput } from '../data/repository';
import type { FinanceRow } from '../data/tables';

const VIEWS = { einnahmen: 'income', fixkosten: 'expense' } as const;
const VIEW_OF: Record<Kind, keyof typeof VIEWS> = { income: 'einnahmen', expense: 'fixkosten' };

function showError(error: unknown, context: string) {
  reportError(error, context);
  notify.error(toUserMessage(error));
}

/**
 * Finanzen. Adresse: `topf=alle` = der gemeinsame Topf, `ansicht=einnahmen|fixkosten` = die Liste (Handy und iPad hochkant
 * als eigener Schritt, sonst daneben), einmalig `eintrag=<id>` und `neu=eintrag`.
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
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState<SheetTarget | null>(null);
  const wide = useMediaQuery('(min-width: 64rem)');

  const pot: Pot = params.get('topf') === 'alle' && !data?.personal ? 'household' : 'private';
  const wanted = params.get('ansicht');
  const view: Kind | null = wanted === 'einnahmen' || wanted === 'fixkosten' ? VIEWS[wanted] : null;
  const potRef = useFadeOnChange<HTMLDivElement>(`${pot}:${view}`);
  const entries = useMemo(
    () => (data?.entries ?? []).filter((e) => data?.personal || e.visibility === pot),
    [data, pot],
  );

  const search = (next: Pot, kind: Kind | null) => {
    const query = new URLSearchParams({ ...(next === 'household' ? { topf: 'alle' } : {}), ...(kind ? { ansicht: VIEW_OF[kind] } : {}) });
    return query.toString();
  };
  const showPot = (next: Pot, kind = view) => setParams(search(next, kind), { replace: true });

  const openId = params.get('eintrag');
  const wantsNew = params.get('neu') === 'eintrag';
  useEffect(() => {
    if (!data || (!openId && !wantsNew)) return;
    const row = openId ? data.entries.find((e) => e.id === openId) : undefined;
    if (row) setSheet({ row, kind: row.kind === 'income' ? 'income' : 'expense' });
    else if (wantsNew) setSheet({ row: null, kind: 'expense' });
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('eintrag');
        next.delete('neu');
        if (row?.visibility === 'household' && !data.personal) next.set('topf', 'alle');
        return next;
      },
      { replace: true },
    );
  }, [data, openId, wantsNew, setParams]);

  if (!data) return <LoadingScreen label={t('module.finance')} />;

  const open = (row: FinanceRow) => setSheet({ row, kind: row.kind === 'income' ? 'income' : 'expense' });
  const add = () => setSheet({ row: null, kind: view ?? 'expense' });

  async function save(input: FinanceInput, base: FinanceInput | null) {
    if (!sheet) return;
    try {
      const saved = sheet.row && base ? await updateEntry(db, ctx, sheet.row.id, input, base) : await createEntry(db, ctx, input);
      setSheet(null);
      // Neues ist immer erst privat, und beim Umstellen wandert der Eintrag: dorthin mitgehen, sonst wirkt er verschwunden
      if (!data?.personal && saved.visibility !== pot) showPot(saved.visibility);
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

  const back = () =>
    (window.history.state as { idx?: number } | null)?.idx ? void navigate(-1) : setParams(search(pot, null), { replace: true });
  const listOnly = view !== null && !wide;
  const listed: Kind = view ?? 'expense';
  const sums = summary(entries, monthOf(today));
  const addButton = (className: string) => (
    <Button onClick={add} className={className}>
      <Plus />
      {t('finance.new')}
    </Button>
  );
  const list = (
    <section className="flex min-w-0 flex-col gap-3">
      {listOnly ? null : <h2 className="text-[19px] font-semibold">{t(`finance.${listed}`)}</h2>}
      <p className="text-muted-foreground">
        <WithMoney text={t('finance.together')} cents={listed === 'income' ? sums.income : sums.fixed} />
      </p>
      <EntryList kind={listed} entries={entries} today={today} onOpen={open} />
    </section>
  );

  return (
    <>
      {listOnly ? (
        <Button variant="ghost" className="mb-1 -ml-3 text-muted-foreground" onClick={back}>
          <ArrowLeft />
          {t('finance.back')}
        </Button>
      ) : null}
      <PageHeader
        title={t(listOnly ? `finance.${listed}` : 'module.finance')}
        notFirst={listOnly}
        topActions={!listOnly}
        actions={
          <>
            <EyeButton />
            {addButton('max-md:hidden')}
          </>
        }
      />
      <div ref={potRef} className={cn('flex flex-col gap-4 max-md:pb-16', !wide && 'max-w-3xl')}>
        {data.personal ? null : (
          <PotSwitch value={pot} onChange={(next) => showPot(next)} label={t('finance.pot.label')} className="w-full max-w-md" />
        )}
        {!entries.length ? (
          <EmptyState icon={Wallet} accent="finance" title={t('finance.empty.title')} text={t(`finance.empty.${pot}`)} />
        ) : listOnly ? (
          list
        ) : (
          <div className={cn(wide && 'grid grid-cols-2 items-start gap-6')}>
            <Overview entries={entries} today={today} linkTo={(kind) => `/finanzen?${search(pot, kind)}`} active={wide ? listed : null} onOpen={open} />
            {wide ? list : null}
          </div>
        )}
        {pot === 'household' && !data.personal && !listOnly ? (
          <p className="flex max-w-3xl gap-3 px-1 text-[15px] text-muted-foreground">
            <Users aria-hidden className="mt-0.5 size-5 shrink-0" />
            {t('finance.pot.householdNote', { name: households.find((h) => h.id === householdId)?.name ?? '' })}
          </p>
        ) : null}
      </div>

      {/* Handy: schwebend über der unteren Leiste, wie in der bestätigten Vorschau */}
      {addButton('fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+84px)] z-30 h-13 rounded-2xl px-5 shadow-float md:hidden')}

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

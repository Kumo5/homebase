import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { FileUp, Lock, TriangleAlert, Undo2, Users } from 'lucide-react';
import { AppError, reportError, toUserMessage } from '@/shared/errors/errors';
import { householdMembers, type MyHousehold } from '@/shared/household/households';
import { personalHouseholdId } from '@/shared/household/ids';
import { t } from '@/shared/i18n';
import { useLeaveUnsaved, useUnsaved } from '@/shared/lib/unsaved';
import { formatDateTime } from '@/shared/i18n/format';
import { applyImport, lastImport, lostPhotos, previewImport, undoImport, type ImportReceipt } from '@/shared/import/apply';
import { readBackup, type ImportFile } from '@/shared/import/file';
import { buildRows, defaultSelection, keepSelection, type ImportPlan } from '@/shared/import/plan';
import type { ImportRules } from '@/shared/import/types';
import { useImportRules } from '@/shared/import/useImportRules';
import { cn } from '@/shared/lib/utils';
import { useData } from '@/shared/sync/DataProvider';
import { Button } from '@/shared/ui/button';
import { ConfirmDialog } from '@/shared/ui/confirm-dialog';
import { ImportPreview } from './ImportPreview';
import { amount, entries, entriesAndPhotos } from './importText';
import { SettingsSheetRow } from './SettingsGroup';

/** „Daten importieren“: liest einen Homebase-Export ein. Es kommt nur etwas dazu, Vorhandenes bleibt, wie es ist. */
export function ImportSection() {
  return (
    <SettingsSheetRow name="import" icon={FileUp} title={t('settings.import')} text={t('settings.import.short')} hint={t('settings.import.hint')}>
      <ImportFlow />
    </SettingsSheetRow>
  );
}

const photoCount = (count: number) => amount(count, 'import.photo', 'import.photos');

type Checked = { plan: ImportPlan; rules: ImportRules; household: MyHousehold; others: number };

function ImportFlow() {
  const { db, userId, householdId, households, tables, files, syncNow } = useData();
  const loadRules = useImportRules();
  const input = useRef<HTMLInputElement>(null);
  const targets = households.filter((h) => h.role !== 'guest');
  const [file, setFile] = useState<{ name: string; content: ImportFile } | null>(null);
  const [wanted, setWanted] = useState(householdId);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [added, setAdded] = useState<ImportReceipt | null>(null);
  // Nur wer in der Vorschau etwas an- oder abgewählt hat, hat etwas zu verlieren. `preset` = Auswahl ohne eigene Änderungen
  const [preset, setPreset] = useState<ReadonlySet<string>>(new Set());
  const leave = useLeaveUnsaved();
  useUnsaved(false, checked !== null && (selection.size !== preset.size || [...selection].some((key) => !preset.has(key))));
  const target = targets.find((h) => h.id === wanted) ?? targets[0];

  /** Alles, was schiefgeht, steht im Blatt; gespeichert ist dann nichts */
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (problem) {
      if (!(problem instanceof AppError)) reportError(problem, 'Import');
      setError(toUserMessage(problem));
    } finally {
      setBusy(false);
    }
  }

  /** Erst mit dem neuesten Stand vom Server lässt sich sagen, was es schon gibt */
  async function syncOrStop() {
    if (!(await syncNow()).ok) throw new AppError('import.error.offline');
  }

  function open(picked: File | undefined) {
    if (!picked) return;
    void run(async () => setFile({ name: picked.name, content: await readBackup(picked) }));
  }

  async function check(household: MyHousehold, before?: Checked) {
    if (!file) return;
    await syncOrStop();
    const rules = await loadRules();
    const setup = { db, tables, rules, target: { userId, householdId: household.id } };
    const plan = await previewImport(setup, file.content, new Date(), await lostPhotos(setup, file.content, files));
    const members = await householdMembers(db, household.id, userId);
    setSelection(before ? keepSelection(before.plan, selection, plan) : defaultSelection(plan));
    setPreset(before ? keepSelection(before.plan, preset, plan) : defaultSelection(plan));
    setChecked({ plan, rules, household, others: members.filter((m) => !m.isMe && !m.former).length });
  }

  async function save() {
    if (!file || !checked) return;
    await syncOrStop();
    const setup = { db, tables, rules: checked.rules, target: { userId, householdId: checked.household.id } };
    try {
      setAdded(await applyImport(setup, file.content, checked.plan, selection));
    } catch (problem) {
      // Neu geprüft zeigt die Vorschau gleich den jetzigen Stand
      if (problem instanceof AppError && problem.textKey === 'import.error.changed') await check(checked.household, checked);
      throw problem;
    }
    setChecked(null);
    setFile(null);
    void syncNow();
  }

  const rows = useMemo(
    () => (checked ? buildRows(checked.plan, tables, checked.rules, selection, { userId, householdId: checked.household.id }, new Date()) : null),
    [checked, tables, selection, userId],
  );

  const problem = error ? (
    <p role="alert" className="flex items-start gap-2 text-destructive">
      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
      {error}
    </p>
  ) : null;

  if (checked && rows) {
    const { household, others } = checked;
    const chosenGaps = [...checked.plan.gaps.values()].filter((gap) => selection.has(gap.key));
    const gaps = chosenGaps.length;
    const privateGaps = chosenGaps.filter((gap) => gap.private).length;
    const total = entriesAndPhotos(rows.count, gaps);
    const audience = others === 0 ? t('import.confirm.alone') : others === 1 ? t('import.confirm.one') : t('import.confirm.many', { count: others });
    const secret = rows.privateCount || privateGaps ? ` ${t('import.confirm.private', { count: entriesAndPhotos(rows.privateCount, privateGaps) })}` : '';
    // Im persönlichen Haushalt steht nichts auf „Nur für mich“, gesehen hat es trotzdem niemand sonst
    const wasMine = !household.personal && file?.content.householdId === personalHouseholdId(userId) && (rows.count > rows.privateCount || gaps > 0);
    return (
      <div className="flex flex-col gap-4">
        <TargetName household={household} />
        {wasMine ? (
          <p className="flex items-start gap-2 rounded-xl border border-border px-4 py-3">
            <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
            {t('import.wasMine')}
          </p>
        ) : null}
        <ImportPreview plan={checked.plan} rules={checked.rules} selection={selection} onChange={setSelection} />
        <div className="sticky -bottom-5 -mx-4 -mb-5 flex flex-col gap-2 border-t border-border bg-popover px-4 pt-3 pb-5">
          {problem}
          <div className="flex gap-2">
            <Button variant="outline" disabled={busy} onClick={() => leave(() => setChecked(null))}>
              {t('import.back')}
            </Button>
            <Button className="flex-1" disabled={busy || !(rows.count || gaps)} onClick={() => (household.personal ? void run(save) : setAsking(true))}>
              {busy ? t('import.working') : rows.count || gaps ? t('import.add', { count: total }) : t('import.nothing')}
            </Button>
          </div>
        </div>
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title={t('import.confirm.title', { name: household.name })}
          description={`${t(rows.count + gaps === 1 ? 'import.confirm.textOne' : 'import.confirm.text', { count: total, name: household.name })} ${audience}${secret}${wasMine ? ` ${t('import.wasMine')}` : ''}`}
          confirmLabel={t('import.add', { count: total })}
          onConfirm={() => void run(save)}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {added ? <p role="status">{t('import.done', { count: entriesAndPhotos(added.count, added.gaps), name: households.find((h) => h.id === added.householdId)?.name ?? '' })}</p> : null}
      <input
        ref={input}
        type="file"
        accept=".zip,.json,application/zip,application/x-zip-compressed,application/json"
        className="hidden"
        aria-label={t('import.choose')}
        onChange={(event) => {
          open(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {file && target ? (
        <>
          <p className="[overflow-wrap:anywhere]">
            <span className="font-medium">{file.name}</span>
            {file.content.exportedAt ? (
              <span className="block text-sm text-muted-foreground">{t('import.from', { time: formatDateTime(new Date(file.content.exportedAt)) })}</span>
            ) : null}
            {file.content.photos.size ? <span className="block text-sm text-muted-foreground">{t('import.photosIn', { photos: photoCount(file.content.photos.size) })}</span> : null}
          </p>
          {file.content.brokenPhotos ? <p className="text-sm text-destructive">{t('import.photosBroken', { photos: photoCount(file.content.brokenPhotos) })}</p> : null}
          {file.content.photos.size || file.content.brokenPhotos ? null : <p className="text-sm text-muted-foreground">{t('import.noPhotos')}</p>}
          <fieldset className="flex flex-col gap-2">
            <legend className="pb-2 text-[15px] font-medium">{t('import.target')}</legend>
            {targets.map((h) => (
              <label
                key={h.id}
                className={cn(
                  'flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2.5',
                  h.id === target.id ? 'border-primary bg-primary/10' : 'border-border bg-card',
                )}
              >
                <input type="radio" name="import-target" checked={h.id === target.id} onChange={() => setWanted(h.id)} className="size-5 shrink-0 accent-[var(--primary)]" />
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium [overflow-wrap:anywhere]">{h.name}</span>
                  <span className="text-sm text-muted-foreground">{t(h.personal ? 'import.target.personal' : 'import.target.shared')}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {problem}
          <Button disabled={busy} onClick={() => void run(() => check(target))}>
            {busy ? t('import.checking') : t('import.check')}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => input.current?.click()}>
            {t('import.other')}
          </Button>
        </>
      ) : (
        <>
          <p className="text-muted-foreground">{t('import.intro')}</p>
          {problem}
          <Button variant="outline" className="self-start" disabled={busy} onClick={() => input.current?.click()}>
            <FileUp />
            {t('import.choose')}
          </Button>
          <LastImport busy={busy} run={run} syncOrStop={syncOrStop} onUndone={() => setAdded(null)} />
        </>
      )}
    </div>
  );
}

/** Wohin es geht, groß und deutlich */
function TargetName({ household }: { household: MyHousehold }) {
  const Icon = household.personal ? Lock : Users;
  return (
    <div className="flex items-center gap-3 rounded-xl bg-muted px-4 py-3">
      <Icon aria-hidden className="size-5 shrink-0" />
      <p className="min-w-0">
        <span className="block text-sm">{t('import.target')}</span>
        <span className="block text-lg leading-snug font-semibold [overflow-wrap:anywhere]">{household.name}</span>
        <span className="block text-sm">{t(household.personal ? 'import.target.personal' : 'import.target.shared')}</span>
      </p>
    </div>
  );
}

function LastImport({
  busy,
  run,
  syncOrStop,
  onUndone,
}: {
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  syncOrStop: () => Promise<void>;
  onUndone: () => void;
}) {
  const { db, tables, households, syncNow } = useData();
  const last = useLiveQuery(() => lastImport(db), [db]);
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const household = last ? households.find((h) => h.id === last.householdId && h.role !== 'guest') : undefined;

  if (!last || !household) return result ? <p role="status">{result}</p> : null;

  async function undo() {
    await syncOrStop();
    const { removed, kept, photosRemoved, photosKept } = await undoImport(db, tables);
    onUndone();
    setResult(`${t('import.undo.done', { count: entriesAndPhotos(removed, photosRemoved) })}${photosKept ? ` ${t('import.undo.photosKept', { count: photosKept })}` : ''}${kept ? ` ${t('import.undo.kept', { count: entries(kept) })}` : ''}`);
    void syncNow();
  }

  return (
    <div className="flex flex-col items-start gap-2 border-t border-border pt-4">
      <p>
        <span className="block font-medium">{t('import.last')}</span>
        <span className="block text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {t('import.last.text', { time: formatDateTime(new Date(last.at)), count: entriesAndPhotos(last.count, last.gaps), name: household.name })}
        </span>
      </p>
      <Button variant="outline" disabled={busy} onClick={() => setAsking(true)}>
        <Undo2 />
        {t('import.undo')}
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('import.undo.title')}
        description={t('import.undo.text', { name: household.name })}
        confirmLabel={t('import.undo')}
        destructive
        onConfirm={() => void run(undo)}
      />
    </div>
  );
}

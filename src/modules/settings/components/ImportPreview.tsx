import { useId, useMemo, useState } from 'react';
import { ChevronDown, Lock } from 'lucide-react';
import { t, type TextKey } from '@/shared/i18n';
import { isChoice, type ImportPlan, type ImportState, type ImportUnit } from '@/shared/import/plan';
import type { ImportRule, ImportRules } from '@/shared/import/types';
import { cn } from '@/shared/lib/utils';
import { Checkbox } from '@/shared/ui/checkbox';
import { amount, entries } from './importText';

const NOTES: Partial<Record<ImportState, TextKey>> = { deleted: 'import.state.deleted', alike: 'import.state.alike' };
/** So viele Namen auf einmal; der Rest kommt auf Wunsch */
const PAGE = 100;

type Choice = Pick<ImportUnit, 'key' | 'title' | 'private' | 'photos'>;
type Group = { key: string; rule: Pick<ImportRule, 'one' | 'many'>; note?: TextKey; units: Choice[] };
type Area = { area: TextKey; groups: Group[]; there: number; blocked: ImportUnit[] };

function groupByArea(plan: ImportPlan, rules: ImportRules): Area[] {
  const areas = new Map<TextKey, Area>();
  const groups = new Map<string, Group>();
  // Zuerst das Eigentliche (Listen), dann die Ordnung dahinter (Kategorien, Geschäfte)
  const tables = Object.keys(rules).sort((a, b) => Number(Boolean(rules[a]!.sameName || rules[a]!.revive)) - Number(Boolean(rules[b]!.sameName || rules[b]!.revive)));
  for (const table of tables) {
    const rule = rules[table]!;
    for (const unit of plan.units.values()) {
      if (unit.table !== table || unit.onlyIfNeeded || (rule.onlyWithParent && unit.state !== 'blocked')) continue;
      let area = areas.get(rule.area);
      if (!area) areas.set(rule.area, (area = { area: rule.area, groups: [], there: 0, blocked: [] }));
      if (unit.state === 'there') area.there++;
      else if (unit.state === 'blocked') area.blocked.push(unit);
      else if (isChoice(unit)) {
        const key = `${table}:${unit.state}`;
        let group = groups.get(key);
        if (!group) {
          groups.set(key, (group = { key, rule, note: NOTES[unit.state], units: [] }));
          area.groups.push(group);
        }
        group.units.push(unit);
      }
    }
  }
  return [...areas.values()];
}

/** Vorschau je Bereich: was neu ist, was es schon gibt, was nicht geht. Angekreuzt wird gruppenweise oder einzeln. */
export function ImportPreview({
  plan,
  rules,
  selection,
  onChange,
}: {
  plan: ImportPlan;
  rules: ImportRules;
  selection: ReadonlySet<string>;
  onChange: (selection: ReadonlySet<string>) => void;
}) {
  const areas = useMemo(() => groupByArea(plan, rules), [plan, rules]);
  const parts = useMemo(() => {
    const count = new Map<string, number>();
    for (const u of plan.units.values()) {
      if (u.parent && u.state !== 'there' && u.state !== 'blocked' && !rules[u.table]!.onlyWithParent) count.set(u.parent, (count.get(u.parent) ?? 0) + 1);
    }
    return count;
  }, [plan, rules]);

  const gaps = useMemo(() => {
    const all = [...plan.gaps.values()];
    const group = (lost: boolean): Group => ({
      key: `gaps:${lost}`,
      rule: { one: 'import.photo', many: 'import.photos' },
      note: lost ? 'import.gaps.lost' : 'import.gaps.empty',
      units: all.filter((gap) => gap.lost === lost).map((gap) => ({ ...gap, title: `${gap.title} (${t(rules[gap.table]!.one)})`, photos: 0 })),
    });
    return [group(false), group(true)].filter((g) => g.units.length);
  }, [plan, rules]);

  function toggle(units: readonly Choice[], on: boolean) {
    const next = new Set(selection);
    for (const u of units) if (on) next.add(u.key);
      else next.delete(u.key);
    onChange(next);
  }

  if (!areas.length) return <p>{t('import.empty')}</p>;
  return (
    <>
      <p className="text-sm text-muted-foreground">{t('import.preview.hint')}</p>
      {areas.map((area) => (
        <section key={area.area} aria-label={t(area.area)}>
          <h3 className="font-semibold">{t(area.area)}</h3>
          <div className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {area.groups.map((group) => (
              <GroupRow key={group.key} group={group} parts={parts} selection={selection} onToggle={toggle} />
            ))}
            {area.there ? <p className="px-4 py-3 text-sm text-muted-foreground">{t(area.there === 1 ? 'import.thereOne' : 'import.there', { count: entries(area.there) })}</p> : null}
            {area.blocked.length ? <BlockedRow units={area.blocked} /> : null}
          </div>
        </section>
      ))}
      {gaps.length ? (
        <section aria-label={t('import.gaps')}>
          <h3 className="font-semibold">{t('import.gaps')}</h3>
          <div className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {gaps.map((group) => (
              <GroupRow key={group.key} group={group} parts={parts} selection={selection} onToggle={toggle} />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

function GroupRow({
  group,
  parts,
  selection,
  onToggle,
}: {
  group: Group;
  parts: ReadonlyMap<string, number>;
  selection: ReadonlySet<string>;
  onToggle: (units: readonly Choice[], on: boolean) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const { units, rule, note } = group;
  const chosen = units.filter((u) => selection.has(u.key)).length;
  const inside = units.reduce((sum, u) => sum + (parts.get(u.key) ?? 0), 0);
  const photos = units.reduce((sum, u) => sum + u.photos, 0);
  const notes = [
    note ? t(note) : null,
    inside ? t('import.with', { count: entries(inside) }) : null,
    photos ? t('import.photosIn', { photos: amount(photos, 'import.photo', 'import.photos') }) : null,
    chosen && chosen < units.length ? t('import.chosen', { count: chosen, total: units.length }) : null,
    group.key === 'items:new' && chosen < units.length ? t('import.itemsHint') : null,
  ].filter(Boolean);
  const title = amount(units.length, rule.one, rule.many);
  return (
    <div>
      <div className="flex items-center gap-3 pl-4">
        <Checkbox
          id={id}
          checked={chosen === units.length ? true : chosen ? 'indeterminate' : false}
          onCheckedChange={() => onToggle(units, chosen < units.length)}
        />
        <label htmlFor={id} className="flex min-h-14 min-w-0 flex-1 cursor-pointer flex-col justify-center py-2">
          <span className="font-medium">{title}</span>
          {notes.map((line) => (
            <span key={line} className="text-sm text-muted-foreground">
              {line}
            </span>
          ))}
        </label>
        <button
          type="button"
          aria-expanded={open}
          aria-label={t(open ? 'import.collapse' : 'import.expand', { name: title })}
          onClick={() => setOpen(!open)}
          className="flex size-14 shrink-0 items-center justify-center text-muted-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <ChevronDown aria-hidden className={cn('size-5 transition-transform', open && 'rotate-180')} />
        </button>
      </div>
      {open ? (
        <ul className="border-t border-border bg-background/50 pb-1">
          {units.slice(0, shown).map((u) => (
            <li key={u.key}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5 pr-4 pl-8">
                <Checkbox checked={selection.has(u.key)} onCheckedChange={(on) => onToggle([u], on === true)} />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  {u.title}
                  {parts.get(u.key) ? <span className="text-sm text-muted-foreground"> ({entries(parts.get(u.key)!)})</span> : null}
                </span>
                {u.private ? <Lock role="img" aria-label={t('import.private')} className="size-4 shrink-0 text-muted-foreground" /> : null}
              </label>
            </li>
          ))}
          {units.length > shown ? (
            <li>
              <button type="button" className="min-h-11 w-full px-8 text-left text-sm font-medium text-primary hover:bg-accent" onClick={() => setShown(shown + PAGE)}>
                {t('import.more')}
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

function BlockedRow({ units }: { units: readonly ImportUnit[] }) {
  return (
    <details className="group">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-2 text-sm text-muted-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
        <span className="flex-1">{t('import.blocked', { count: entries(units.length) })}</span>
        <ChevronDown aria-hidden className="size-5 transition-transform group-open:rotate-180" />
      </summary>
      <ul className="px-4 pb-3 text-sm">
        {units.slice(0, PAGE).map((u) => (
          <li key={u.key} className="py-1 [overflow-wrap:anywhere]">
            {u.title || t('import.unnamed')}: <span className="text-muted-foreground">{t(`import.blocked.${u.reason ?? 'broken'}`)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Lock, Sun } from 'lucide-react';
import { Link } from 'react-router';
import { t } from '@/shared/i18n';
import { formatLongDate } from '@/shared/i18n/format';
import { useToday } from '@/shared/lib/useToday';
import { cachedPushSettings, loadPushSettings, type PushKind } from '@/shared/push/settings';
import { useData } from '@/shared/sync/DataProvider';
import { EmptyState } from '@/shared/ui/empty-state';
import { PageHeader } from '@/shared/ui/page-header';
import { dayList, readDay } from './dayList';

/** Dieselben Zeichen wie in der Meldung (day.ts) */
const SIGNS: Record<PushKind, string> = { calendar: '📅', tasks: '✅', cleaning: '🧹', recipes: '🍝', pantry: '⏳', finance: '📄' };

/** „Dein Tag“: öffnet sich beim Antippen des täglichen Überblicks. Zeigt alle Haushalte, nicht nur den gewählten */
export default function DayPage() {
  const { db, userId, householdId, households, switchHousehold } = useData();
  const day = useToday();
  const [settings, setSettings] = useState(() => cachedPushSettings(userId));
  useEffect(() => {
    // Ohne Internet gilt der zuletzt bekannte Stand
    loadPushSettings(userId).then(setSettings, () => undefined);
  }, [userId]);
  const rows = useLiveQuery(() => Promise.all(households.map((h) => readDay(db, userId, h, day))), [db, userId, households, day]);
  const sections = useMemo(() => rows && dayList(rows, userId, day, settings), [rows, userId, day, settings]);
  const names = new Map(households.map((h) => [h.id, h.name]));
  const several = new Set(sections?.flatMap((s) => s.entries.map((e) => e.householdId))).size > 1;

  return (
    <>
      <PageHeader title={t('day.title')} />
      <p className="-mt-3 mb-6 text-muted-foreground">{formatLongDate(new Date(`${day}T12:00`))}</p>
      {!sections ? (
        <div className="h-40" aria-busy="true" />
      ) : !sections.length ? (
        <EmptyState icon={Sun} title={t('today.none')} />
      ) : (
        <div className="flex flex-col gap-6 pc:max-w-2xl">
          {sections.map(({ kind, entries }) => (
            <section key={kind} aria-labelledby={`day-${kind}`}>
              <h2 id={`day-${kind}`} className="text-[19px] leading-snug font-semibold">
                <span aria-hidden>{SIGNS[kind]} </span>
                {t(`day.kind.${kind}`)}
              </h2>
              <ul className="mt-2 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                {entries.map((entry) => {
                  const sub = [entry.note, several ? names.get(entry.householdId) : null].filter(Boolean).join(' · ');
                  return (
                    <li key={entry.key}>
                      <Link
                        to={entry.to}
                        onClick={() => entry.householdId !== householdId && switchHousehold(entry.householdId)}
                        className="flex min-h-14 items-center gap-3 px-4 py-2 outline-none transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
                      >
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                          <span className="block">
                            {entry.lead ? <b className="font-semibold tabular-nums">{entry.lead} </b> : null}
                            {entry.title}
                          </span>
                          {sub ? <span className="block text-sm text-muted-foreground">{sub}</span> : null}
                        </span>
                        {entry.private ? <Lock role="img" aria-label={t('today.private')} className="size-4 shrink-0 text-muted-foreground" /> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

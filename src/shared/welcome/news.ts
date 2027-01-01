import { BellRing, CalendarClock, GraduationCap, type LucideIcon } from 'lucide-react';
import type { TextKey } from '@/shared/i18n';
import { localToday } from '@/shared/lib/days';
import type { Layout } from '@/shared/modules/layout';
import type { SyncRow } from '@/shared/sync/types';

/**
 * „Was ist neu“ und Einführung (docs/VISION.md 6.13). Eine neue Ausgabe kommt oben in die Liste, höchstens drei Punkte, `id` = Tag des Hochladens.
 * Nur für Spürbares, nicht für kleine Korrekturen.
 */
export type NewsPoint = {
  key: string;
  icon: LucideIcon;
  title: TextKey;
  text: TextKey;
  action: { label: TextKey; to: string; /** Blatt, das dort aufgeht (useHistoryOverlay) */ overlay?: string };
  /** Bereich, um den es geht: Wer ihn nicht sieht, sieht auch den Punkt nicht */
  module?: string;
  /** braucht Schreibrecht, also nichts für Gäste */
  write?: true;
};
export type NewsEdition = { id: string; points: readonly NewsPoint[] };

export const EDITIONS: readonly NewsEdition[] = [
  {
    id: '2027-01-01',
    points: [
      { key: 'reminders', icon: CalendarClock, title: 'news.reminders.title', text: 'news.reminders.text', action: { label: 'news.reminders.action', to: '/kalender' }, module: 'calendar', write: true },
      { key: 'push', icon: BellRing, title: 'news.push.title', text: 'news.push.text', action: { label: 'news.push.action', to: '/einstellungen', overlay: 'settings-push' } },
      { key: 'intro', icon: GraduationCap, title: 'news.intro.title', text: 'news.intro.text', action: { label: 'news.open', to: '/einstellungen', overlay: 'settings-intro' } },
    ],
  },
];
const KEPT = 5;

/** Konten ab diesem Tag bekommen die Einführung von selbst; alle früheren waren schon da */
const INTRO_FROM = '2027-01-01';

const dayOf = (createdAt: unknown) => (typeof createdAt === 'string' && !Number.isNaN(Date.parse(createdAt)) ? localToday(new Date(createdAt)) : null);

/**
 * Wann das Konto entstanden ist. Ohne `server_updated_at` ist es nur das Ersatzprofil, das die App nach einem gescheiterten ersten Abgleich
 * anlegt (household/bootstrap.ts): Es ist immer von heute, auch bei alten Konten.
 */
export const accountCreated = (profile: SyncRow | undefined): unknown => (profile?.server_updated_at ? profile.created_at : undefined);

/** Was diese Person lesen kann, Neuestes zuerst: nur Ausgaben nach dem Entstehen des Kontos und nur Punkte, die sie nutzen kann */
export function editionsFor(createdAt: unknown, can: { write: boolean; modules: ReadonlySet<string> }, all = EDITIONS): NewsEdition[] {
  const since = dayOf(createdAt);
  if (!since) return [];
  return all
    .slice(0, KEPT)
    .filter((e) => e.id > since)
    .map((e) => ({ ...e, points: e.points.filter((p) => (!p.write || can.write) && (!p.module || can.modules.has(p.module))) }))
    .filter((e) => e.points.length > 0);
}

/** Die Ausgabe für die Karte auf der Startseite; null = keine Karte */
export function unreadEdition(editions: readonly NewsEdition[], layout: Pick<Layout, 'newsHint' | 'newsSeen'>): NewsEdition | null {
  const newest = editions[0];
  return layout.newsHint && newest && newest.id > layout.newsSeen ? newest : null;
}

export function isIntroDue(createdAt: unknown, layout: Pick<Layout, 'introDone'>): boolean {
  const since = dayOf(createdAt);
  return !layout.introDone && since !== null && since >= INTRO_FROM;
}

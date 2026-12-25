import type { TodayPoint } from '@/shared/modules/types';

/** So viele Zeilen hat die Karte „Heute“ höchstens; sind es mehr Punkte, ist die letzte „+N weitere“ */
export const TODAY_MAX = 5;

/** Was heute noch ansteht: ohne schon Beendetes, Termine zuerst, danach, was immer stehen bleibt (Aufgaben). `now` = „2026-12-26T14:30“ */
export function pointsNow(points: readonly TodayPoint[], now: string): TodayPoint[] {
  const open = points.filter((p) => p.overAt === null || p.overAt > now);
  return [...open.filter((p) => !p.keep), ...open.filter((p) => p.keep)];
}

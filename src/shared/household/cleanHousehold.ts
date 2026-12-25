import type { HomebaseDB } from '@/shared/db/database';
import { getSupabase } from '@/shared/supabase/client';
import { activeHouseholdIds } from './households';

/**
 * Fotos eines gelöschten Haushalts entfernen (Serverfunktion homebase-clean-household, docs/DATENBANK.md). Das Gerät merkt sich den
 * Haushalt schon VOR dem Löschen: Geht danach etwas schief, holt ein späterer Abgleich es nach. Nie rückwirkend: Haushalte, die
 * vor dieser Fassung gelöscht wurden, stehen nirgends vorgemerkt. Was weg darf, prüft allein der Server.
 */
const KEY = 'households:clean';
const RETRY_MS = 10 * 60 * 1000;
/** So lange darf das Löschen selbst noch unterwegs sein */
const DELETING_MS = 60 * 60 * 1000;
const GIVE_UP_MS = 30 * 24 * 60 * 60 * 1000;

type Waiting = { id: string; since: number; tried: number };
export type CleanAnswer = 'ok' | 'not_allowed' | 'failed';

async function change(db: HomebaseDB, update: (list: Waiting[]) => Waiting[]) {
  await db.transaction('rw', db._meta, async () => {
    const list = ((await db._meta.get(KEY))?.value as Waiting[] | undefined) ?? [];
    const next = update(list);
    if (next.length) await db._meta.put({ key: KEY, value: next });
    else await db._meta.delete(KEY);
  });
}

export const rememberCleanup = (db: HomebaseDB, id: string, now = Date.now()) =>
  change(db, (list) => [...list.filter((w) => w.id !== id), { id, since: now, tried: 0 }]);

const forget = (db: HomebaseDB, id: string) => change(db, (list) => list.filter((w) => w.id !== id));

/** Nach jedem erfolgreichen Abgleich: Vorgemerktes aufräumen, nach einem Fehlschlag frühestens in 10 Minuten wieder */
export async function cleanDeletedHouseholds(
  db: HomebaseDB,
  userId: string,
  request: (id: string) => Promise<CleanAnswer> = requestCleanup,
  now = Date.now(),
): Promise<void> {
  const waiting = ((await db._meta.get(KEY))?.value as Waiting[] | undefined) ?? [];
  if (!waiting.length) return;
  const active = new Set(await activeHouseholdIds(db, userId));
  for (const { id, since, tried } of waiting) {
    if (now - tried < RETRY_MS) continue;
    // Besteht der Haushalt nach dem Abgleich noch, läuft das Löschen gerade erst oder ist gescheitert
    if (active.has(id)) {
      if (now - since > DELETING_MS) await forget(db, id);
      continue;
    }
    if (now - since > GIVE_UP_MS) {
      await forget(db, id);
      continue;
    }
    await change(db, (list) => list.map((w) => (w.id === id ? { ...w, tried: now } : w)));
    // not_allowed: Der Haushalt ist hier weg, wurde aber nicht von dir gelöscht
    if ((await request(id)) !== 'failed') await forget(db, id);
  }
}

async function requestCleanup(id: string): Promise<CleanAnswer> {
  const { data, error } = await getSupabase().functions.invoke<{ ok?: boolean }>('homebase-clean-household', { body: { household_id: id } });
  if (!error) return data?.ok ? 'ok' : 'failed';
  const response = (error as { context?: unknown }).context;
  const body = response instanceof Response ? ((await response.json().catch(() => null)) as { error?: string } | null) : null;
  return body?.error === 'not_allowed' ? 'not_allowed' : 'failed';
}

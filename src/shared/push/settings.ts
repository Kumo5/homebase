import { z } from 'zod';
import { selectOnline } from '@/shared/sync/rpc';
import { classifyError } from '@/shared/sync/supabaseTransport';
import { TransportError } from '@/shared/sync/types';
import { getSupabase } from '@/shared/supabase/client';

/** Bereiche des Überblicks, in der Reihenfolge der Meldung (Namen wie in 0028) */
export const PUSH_KINDS = ['calendar', 'tasks', 'cleaning', 'recipes', 'pantry', 'finance'] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

/** „07:00“; vom Server kommt „07:00:00“ */
const clock = z.string().regex(/^\d\d:\d\d/).transform((time) => time.slice(0, 5));

const schema = z.object({
  daily_on: z.boolean(),
  daily_time: clock,
  muted_kinds: z.array(z.string()),
  muted_households: z.array(z.string()),
  // Vorgaben nur für den Stand im Gerät von vor 0029
  news_on: z.boolean().default(true),
  quiet_on: z.boolean().default(true),
  /** gleich wie `quiet_to` = keine Ruhezeit */
  quiet_from: clock.default('22:00'),
  quiet_to: clock.default('07:00'),
});
export type PushSettings = z.infer<typeof schema>;

/** Gilt, solange das Konto nichts gewählt hat; dieselben Werte wie in der Datenbank */
export const PUSH_DEFAULTS: PushSettings = { daily_on: true, daily_time: '07:00', muted_kinds: ['finance'], muted_households: [], news_on: true, quiet_on: true, quiet_from: '22:00', quiet_to: '07:00' };

const KEY = 'homebase.pushSettings';

/** Zuletzt bekannter Stand, damit „Dein Tag“ auch offline dasselbe zeigt wie die Meldung */
export function cachedPushSettings(userId: string): PushSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { user?: string; settings?: unknown } | null;
    const parsed = stored?.user === userId ? schema.safeParse(stored.settings) : null;
    return parsed?.success ? parsed.data : PUSH_DEFAULTS;
  } catch {
    return PUSH_DEFAULTS;
  }
}

function remember(userId: string, settings: PushSettings): PushSettings {
  try {
    localStorage.setItem(KEY, JSON.stringify({ user: userId, settings }));
  } catch {
    // ohne Speicher gelten offline die Vorgaben
  }
  return settings;
}

export function forgetPushSettings(userId: string): void {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { user?: string } | null;
    if (stored?.user === userId) localStorage.removeItem(KEY);
  } catch {
    // siehe oben
  }
}

export async function loadPushSettings(userId: string): Promise<PushSettings> {
  const [row] = await selectOnline('push_settings', Object.keys(PUSH_DEFAULTS).join(', '), { column: 'user_id', value: userId });
  return remember(userId, row ? schema.parse(row) : PUSH_DEFAULTS);
}

/** Schickt nur das Geänderte: Was ein anderes Gerät inzwischen gewählt hat, bleibt */
export async function savePushSettings(userId: string, patch: Partial<PushSettings>): Promise<void> {
  if (!navigator.onLine) throw new TransportError('offline', 'offline', { status: 0 });
  const { error, status } = await getSupabase().from('push_settings').upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' });
  if (error) throw new TransportError(classifyError(status, error.code, error.message), error.message, { code: error.code, status, cause: error });
  remember(userId, { ...cachedPushSettings(userId), ...patch });
}

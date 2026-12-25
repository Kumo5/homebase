import { t, type TextKey } from '@/shared/i18n';
import { getSupabase } from '@/shared/supabase/client';
import { callRpc } from '@/shared/sync/rpc';

/**
 * Konto löschen (Phase 7e, docs/DATENBANK.md Abschnitt 7). Nur online. Welches Konto gelöscht wird, entscheidet
 * allein die Anmeldung; die Serverfunktion homebase-delete-account prüft zusätzlich das Passwort und, falls eingerichtet, den Code der Authenticator-App.
 */

/** Haushaltsnamen: verschwinden / bleiben für die anderen / verhindern das Löschen (einziger Eigentümer) */
export type DeletionOverview = { delete: string[]; keep: string[]; blocked: string[] };

export function loadDeletionOverview(): Promise<DeletionOverview> {
  return callRpc<DeletionOverview>('account_deletion_overview', {});
}

/**
 * - offline:      gar nicht erst abgeschickt
 * - no_answer:    abgeschickt, aber keine (verständliche) Antwort. Das Konto kann schon gelöscht sein
 * - incomplete:   angefangen und abgebrochen, das Konto besteht noch
 * - server_error: es wurde noch nichts gelöscht
 */
export type DeleteFailure =
  | 'wrong_password'
  | 'code_required'
  | 'wrong_code'
  | 'too_many_attempts'
  | 'last_owner'
  | 'not_signed_in'
  | 'offline'
  | 'no_answer'
  | 'incomplete'
  | 'server_error';

export type DeleteResult = 'deleted' | DeleteFailure;

const FROM_SERVER = new Map<string, DeleteResult>([
  ['wrong_password', 'wrong_password'],
  ['code_required', 'code_required'],
  ['wrong_code', 'wrong_code'],
  ['too_many_attempts', 'too_many_attempts'],
  ['last_owner', 'last_owner'],
  ['not_signed_in', 'not_signed_in'],
  ['incomplete', 'incomplete'],
  ['server_error', 'server_error'],
  // Antwort des ersten Versuchs ging verloren, das Löschen hat aber geklappt
  ['account_gone', 'deleted'],
]);

/** Nach diesen Ergebnissen kann schon etwas gelöscht sein. Spätere Meldungen dürfen das nicht mehr bestreiten */
export function mayHaveStarted(failure: DeleteFailure): boolean {
  return failure === 'no_answer' || failure === 'incomplete';
}

/**
 * Meldung zu einem Fehlschlag: Ursache und, wo sie feststeht, der Stand („nichts gelöscht“). Lief schon ein
 * früherer Versuch ins Ungewisse (`startedBefore`), steht dort stattdessen, dass der Stand unklar ist.
 */
export function deleteFailureText(failure: DeleteFailure, startedBefore: boolean): string {
  const cause = t(CAUSE_TEXT[failure]);
  if (failure !== 'offline' && failure !== 'server_error' && failure !== 'not_signed_in' && failure !== 'too_many_attempts') {
    return cause;
  }
  return `${cause} ${t(startedBefore ? 'deleteAccount.state.unclear' : 'deleteAccount.state.nothing')}`;
}

const CAUSE_TEXT: Record<DeleteFailure, TextKey> = {
  wrong_password: 'deleteAccount.error.wrong_password',
  code_required: 'deleteAccount.error.code_required',
  wrong_code: 'deleteAccount.error.wrong_code',
  too_many_attempts: 'deleteAccount.error.too_many_attempts',
  last_owner: 'deleteAccount.error.last_owner',
  not_signed_in: 'deleteAccount.error.not_signed_in',
  offline: 'deleteAccount.error.offline',
  no_answer: 'deleteAccount.error.no_answer',
  incomplete: 'deleteAccount.error.incomplete',
  server_error: 'deleteAccount.error.server_error',
};

type InvokeResult = { data: unknown; error: unknown };

function invokeDelete(password: string, code: string): Promise<InvokeResult> {
  return getSupabase().functions.invoke('homebase-delete-account', { body: code ? { password, code } : { password } });
}

export async function deleteOwnAccount(
  password: string,
  code = '',
  invoke: (password: string, code: string) => Promise<InvokeResult> = invokeDelete,
  online: () => boolean = () => navigator.onLine,
): Promise<DeleteResult> {
  if (!online()) return 'offline';
  let result: InvokeResult;
  try {
    result = await invoke(password, code);
  } catch {
    return 'no_answer';
  }
  if (!result.error) return (result.data as { ok?: unknown } | null)?.ok === true ? 'deleted' : 'no_answer';

  const context = (result.error as { context?: unknown }).context;
  if (!(context instanceof Response)) return 'no_answer';
  const body = (await context.json().catch(() => null)) as { error?: unknown } | null;
  return (typeof body?.error === 'string' ? FROM_SERVER.get(body.error) : undefined) ?? 'no_answer';
}

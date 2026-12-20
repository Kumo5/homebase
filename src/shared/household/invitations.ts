import { t, type TextKey } from '@/shared/i18n';
import { callRpc, selectOnline } from '@/shared/sync/rpc';
import { TransportError } from '@/shared/sync/types';
import type { HouseholdRole } from './tables';

/**
 * Einladungen, Rollen und Mitglieder (Phase 7b/7c). Alles, was Rechte verändert, läuft nur online über die
 * geprüften Datenbank-Funktionen aus Migration 0012; die Funktionen prüfen selbst, wer was darf.
 * Einladungen liegen bewusst nicht auf dem Gerät (nur Eigentümer sehen sie, der Code nur einmal beim Erstellen).
 */

export const INVITE_DAYS = [1, 7, 30] as const;
export type InviteDays = (typeof INVITE_DAYS)[number];
export const DEFAULT_INVITE_DAYS: InviteDays = 7;
export const INVITE_ROLES = ['member', 'guest'] as const satisfies readonly HouseholdRole[];
export const MEMBER_NAME_MAX = 50;
export const INVITE_LABEL_MAX = 50;

/** Erlaubte Zeichen eines Codes (ohne I, O, 0, 1: leicht zu verwechseln), wie in der Datenbank */
const CODE_RE = /^[A-HJ-NP-Z2-9]{12}$/;

/** Code so, wie die Datenbank ihn vergleicht: nur Buchstaben und Ziffern, groß */
export function normalizeInviteCode(input: string): string {
  return input.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

/** Sieht wie ein gültiger Code aus (12 Zeichen aus dem Alphabet)? Ob es ihn gibt, weiß nur der Server. */
export function isInviteCodeShape(input: string): boolean {
  return CODE_RE.test(normalizeInviteCode(input));
}

/** Zum Lesen und Abtippen: XXXX-XXXX-XXXX */
export function formatInviteCode(input: string): string {
  const code = normalizeInviteCode(input);
  return code.match(/.{1,4}/g)?.join('-') ?? '';
}

/** Link zur Einladung: …/homebase/#/einladung?code=XXXX-XXXX-XXXX */
export function inviteLink(code: string, base = `${window.location.origin}${import.meta.env.BASE_URL}`): string {
  return `${base}#/einladung?code=${formatInviteCode(code)}`;
}

/** Text zum Teilen: Einladung, Link und Hinweis, den Link im Browser statt in WhatsApp zu öffnen (Wunsch 2026-12-20) */
export function shareMessage(householdName: string, code: string, link: string): string {
  return `${t('invite.shareText', { name: householdName, code })}\n${link}\n\n${t('invite.shareHint')}`;
}

/* ---------- Code zwischen Einladungs-Link, Anmelden und Beitreten merken (nur dieser Tab) ---------- */

const PENDING_KEY = 'homebase:pending-invite';

export function rememberPendingInvite(code: string, storage: Pick<Storage, 'setItem'> = sessionStorage): void {
  try {
    storage.setItem(PENDING_KEY, normalizeInviteCode(code));
  } catch {
    // privater Modus: dann muss der Code nach dem Anmelden von Hand eingegeben werden
  }
}

export function readPendingInvite(storage: Pick<Storage, 'getItem'> = sessionStorage): string | null {
  try {
    const value = storage.getItem(PENDING_KEY);
    return value && isInviteCodeShape(value) ? value : null;
  } catch {
    return null;
  }
}

export function clearPendingInvite(storage: Pick<Storage, 'removeItem'> = sessionStorage): void {
  try {
    storage.removeItem(PENDING_KEY);
  } catch {
    // nichts zu tun
  }
}

const SIGNUP_NAME_KEY = 'homebase:pending-invite-name';

/** Nach einem neuen Konto über die Einladung: Name merken, damit „Beitreten“ nach dem Anmelden von selbst weiterläuft */
export function rememberPendingSignupName(name: string, storage: Pick<Storage, 'setItem'> = sessionStorage): void {
  try {
    storage.setItem(SIGNUP_NAME_KEY, name.trim());
  } catch {
    // dann eben von Hand auf „Beitreten“ tippen
  }
}

/** Liest den gemerkten Namen und vergisst ihn gleich (nur einmal automatisch weiter) */
export function takePendingSignupName(storage: Pick<Storage, 'getItem' | 'removeItem'> = sessionStorage): string | null {
  try {
    const value = storage.getItem(SIGNUP_NAME_KEY);
    storage.removeItem(SIGNUP_NAME_KEY);
    return value?.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

/* ---------- Aufrufe ---------- */

export type CreatedInvitation = { id: string; code: string; expires_at: string };

export async function createInvitation(
  householdId: string,
  role: (typeof INVITE_ROLES)[number],
  days: InviteDays,
  label: string,
): Promise<CreatedInvitation> {
  return callRpc<CreatedInvitation>('create_invitation', {
    p_household_id: householdId,
    p_role: role,
    p_days: days,
    p_label: label.trim() || null,
  });
}

export async function revokeInvitation(id: string): Promise<void> {
  await callRpc('revoke_invitation', { p_id: id });
}

export type OpenInvitation = {
  id: string;
  role: HouseholdRole;
  label: string | null;
  created_at: string;
  expires_at: string;
};

type InvitationRow = OpenInvitation & { used_at: string | null; revoked_at: string | null };

/** Noch nicht benutzte, nicht zurückgezogene und nicht abgelaufene Einladungen, neueste zuerst */
export function openInvitations(rows: readonly InvitationRow[], now = new Date()): OpenInvitation[] {
  return rows
    .filter((r) => !r.used_at && !r.revoked_at && Date.parse(r.expires_at) > now.getTime())
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(({ id, role, label, created_at, expires_at }) => ({ id, role, label, created_at, expires_at }));
}

export async function loadOpenInvitations(householdId: string): Promise<OpenInvitation[]> {
  const rows = await selectOnline<InvitationRow>(
    'household_invitations',
    'id, role, label, created_at, expires_at, used_at, revoked_at',
    { column: 'household_id', value: householdId },
  );
  return openInvitations(rows);
}

export type JoinResult = { householdId: string; householdName: string; alreadyMember: boolean };

/** Fehler, deren Schlüssel aus der Datenbank oder der Serverfunktion kommt (z. B. 'invitation_used') */
export class InviteError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'InviteError';
    this.code = code;
  }
}

/** Mit einem bestehenden Konto einer Einladung folgen */
export async function acceptInvitation(code: string, displayName: string): Promise<JoinResult> {
  const data = await callRpc<{ error?: string; household_id?: string; household_name?: string; already_member?: boolean }>(
    'accept_invitation',
    { p_code: normalizeInviteCode(code), p_display_name: displayName.trim() },
  );
  if (data?.error) throw new InviteError(data.error);
  if (!data?.household_id) throw new InviteError('server_error');
  return {
    householdId: data.household_id,
    householdName: data.household_name ?? '',
    alreadyMember: Boolean(data.already_member),
  };
}

export async function setMemberRole(memberId: string, role: HouseholdRole): Promise<void> {
  await callRpc('set_member_role', { p_member_id: memberId, p_role: role });
}

export async function removeMember(memberId: string): Promise<void> {
  await callRpc('remove_member', { p_member_id: memberId });
}

export async function leaveHousehold(householdId: string): Promise<void> {
  await callRpc('leave_household', { p_household_id: householdId });
}

export async function setDisplayName(householdId: string, name: string): Promise<void> {
  await callRpc('set_display_name', { p_household_id: householdId, p_name: name.trim() });
}

/* ---------- Meldungen ---------- */

const KNOWN: Record<string, TextKey> = {
  invalid_code: 'invite.error.invalid_code',
  invitation_used: 'invite.error.invitation_used',
  invitation_expired: 'invite.error.invitation_expired',
  too_many_attempts: 'invite.error.too_many_attempts',
  email_taken: 'invite.error.email_taken',
  email_mismatch: 'invite.error.email_mismatch',
  invalid_email: 'invite.error.invalid_email',
  weak_password: 'invite.error.weak_password',
  password_too_long: 'invite.error.password_too_long',
  invalid_name: 'invite.error.invalid_name',
  last_owner: 'invite.error.last_owner',
  last_member: 'invite.error.last_member',
  is_self: 'invite.error.is_self',
  personal_household: 'invite.error.personal_household',
  too_many_invitations: 'invite.error.too_many_invitations',
  not_member: 'invite.error.not_member',
  not_owner: 'invite.error.not_owner',
  offline: 'households.error.offline',
};

/** Verständliche Meldung zu einem Fehler beim Einladen, Beitreten oder Verwalten */
export function inviteErrorMessage(error: unknown): string {
  let code: string | undefined;
  if (error instanceof InviteError) code = error.code;
  else if (error instanceof TransportError) code = error.kind === 'offline' ? 'offline' : error.code;
  const key = code ? KNOWN[code] : undefined;
  return key ? t(key) : t('households.error.generic');
}

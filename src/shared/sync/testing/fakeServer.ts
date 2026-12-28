import { MAX_AHEAD_MS, compareTs } from '../time';
import { TransportError, type AcceptedRow, type SyncRow, type SyncTransport } from '../types';

/**
 * Nachgebauter Server für Tests (nur in *.test.ts benutzt). Wendet dieselben Regeln an wie der
 * Trigger homebase_private.sync_before_write (supabase/migrations/0001_grundlagen.sql):
 * - ältere Änderung (updated_at) wird verworfen und fehlt in der Rückgabe
 * - updated_at höchstens einen Tag voraus, sonst gekürzt (0024)
 * - unveränderliche Spalten bleiben, created_by setzt der Server
 * - server_updated_at setzt der Server (mit Mikrosekunden und „+00:00“ wie Postgres)
 * - optional: Regeln einzelner Tabellen (`guards`), die zusätzliche Trigger nachbilden
 *   (z. B. items_zusammenfuehren aus 0005: serverItemsMergeGuard in shared/catalog/mergeGuard.ts)
 */
export type RowGuard = (existing: SyncRow, incoming: SyncRow) => SyncRow;

/** Trigger, der VOR dem Vergleich der Änderungszeit läuft (z. B. tasks_guard aus 0016), auch beim Anlegen */
export type EarlyGuard = (existing: SyncRow | undefined, incoming: SyncRow, userId: string) => SyncRow;

/** Postgres gibt jede Zeit mit „+00:00“ zurück, nie mit „Z“ */
function asPostgres(row: SyncRow): SyncRow {
  const time = (value: unknown) => (typeof value === 'string' ? value.replace(/Z$/, '+00:00') : value);
  const copy: SyncRow = { ...row };
  for (const key of ['created_at', 'updated_at', 'deleted_at']) if (key in copy) (copy as Record<string, unknown>)[key] = time(copy[key]);
  return copy;
}

function capped(ts: string): string {
  const latest = new Date(Date.now() + MAX_AHEAD_MS).toISOString();
  return compareTs(ts, latest) > 0 ? latest : ts;
}

export class FakeServer {
  readonly tables = new Map<string, Map<string, SyncRow>>();
  /** alle Upsert-Aufrufe in Reihenfolge (Tabellenname je Aufruf) */
  readonly upsertLog: string[] = [];
  offline = false;
  /** alle Zeilen bekommen dieselbe Server-Zeit (Test: Seitengrenze) */
  freezeClock = false;
  /** Zeilen mit diesem Wert in `name` lehnt der Server dauerhaft ab (wie ein Check-Constraint) */
  rejectName: string | null = null;
  private micros = Date.parse('2026-01-01T00:00:00Z') * 1000;
  private immutable: Record<string, string[]> = {};
  /** Fremdschlüssel je Tabelle (Spalte → Eltern-Tabelle), geprüft wie in Postgres */
  private foreignKeys: Record<string, Record<string, string>> = {};
  private guards: Record<string, RowGuard> = {};

  constructor(
    immutable: Record<string, string[]> = {},
    foreignKeys: Record<string, Record<string, string>> = {},
    guards: Record<string, RowGuard> = {},
    private readonly earlyGuards: Record<string, EarlyGuard> = {},
  ) {
    this.immutable = immutable;
    this.foreignKeys = foreignKeys;
    this.guards = guards;
  }

  /** Wie Postgres: Verweist eine Zeile auf eine Elternzeile, die es (noch) nicht gibt, scheitert der ganze Aufruf. */
  private checkForeignKeys(table: string, rows: Record<string, unknown>[]) {
    for (const [column, parent] of Object.entries(this.foreignKeys[table] ?? {})) {
      for (const row of rows) {
        const value = row[column];
        if (value != null && !this.table(parent).has(String(value))) {
          throw new TransportError(
            'permanent',
            `insert or update on table "${table}" violates foreign key constraint (${column})`,
            { code: '23503', status: 409 },
          );
        }
      }
    }
  }

  table(name: string): Map<string, SyncRow> {
    let t = this.tables.get(name);
    if (!t) this.tables.set(name, (t = new Map()));
    return t;
  }

  private nextTs(): string {
    if (!this.freezeClock) this.micros += 1 + Math.floor(Math.random() * 3);
    const ms = Math.floor(this.micros / 1000);
    const rest = String(this.micros % 1000).padStart(3, '0');
    return `${new Date(ms).toISOString().slice(0, 23)}${rest}+00:00`;
  }

  private check() {
    if (this.offline) throw new TransportError('offline', 'Failed to fetch', { status: 0 });
  }

  /** Transport für ein Gerät eines bestimmten Nutzers */
  transportFor(userId: string, hooks: { beforeUpsert?: (table: string) => Promise<void> } = {}): SyncTransport {
    return {
      upsert: async (table, rows) => {
        this.check();
        await hooks.beforeUpsert?.(table);
        if (this.rejectName && rows.some((r) => r.name === this.rejectName)) {
          throw new TransportError('permanent', 'new row violates check constraint', { code: '23514', status: 400 });
        }
        this.checkForeignKeys(table, rows);
        this.upsertLog.push(table);
        const store = this.table(table);
        const accepted: AcceptedRow[] = [];
        for (const raw of rows) {
          const existing = store.get(String(raw.id));
          const early = this.earlyGuards[table];
          const sent = early ? early(existing, { ...existing, ...raw } as SyncRow, userId) : (raw as SyncRow);
          const row = { ...sent, updated_at: capped(sent.updated_at) };
          if (existing && compareTs(row.updated_at, capped(existing.updated_at)) < 0) continue;
          let merged: SyncRow = existing ? { ...existing, ...row } : { created_by: userId, ...row };
          if (existing) for (const col of this.immutable[table] ?? []) merged[col] = existing[col];
          const guard = this.guards[table];
          if (existing && guard) merged = guard(existing, merged);
          merged.server_updated_at = this.nextTs();
          store.set(row.id, merged);
          accepted.push({ id: merged.id, updated_at: merged.updated_at, server_updated_at: merged.server_updated_at });
        }
        return accepted;
      },

      fetchChanges: async (table, { since, after, limit, householdId }) => {
        this.check();
        const rows = [...this.table(table).values()]
          .filter((r) => !householdId || r.household_id === householdId)
          .filter((r) => {
            const ts = String(r.server_updated_at);
            if (after) return compareTs(ts, after.ts) > 0 || (compareTs(ts, after.ts) === 0 && r.id > after.id);
            return !since || compareTs(ts, since) > 0;
          })
          .sort((a, b) => compareTs(String(a.server_updated_at), String(b.server_updated_at)) || (a.id < b.id ? -1 : 1));
        return rows.slice(0, limit).map(asPostgres);
      },

      fetchRows: async (table, ids) => {
        this.check();
        return ids.map((id) => this.table(table).get(id)).filter((r): r is SyncRow => Boolean(r)).map(asPostgres);
      },
    };
  }
}

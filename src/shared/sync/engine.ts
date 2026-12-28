import type { HomebaseDB } from '@/shared/db/database';
import { backoffDelay } from './backoff';
import { DOWNLOAD_OVERLAP_MS, MAX_AHEAD_MS, compareTs, hasValidTimes, minusMs } from './time';
import {
  SERVER_ONLY_COLUMNS,
  TransportError,
  type AcceptedRow,
  type ErrorKind,
  type OutboxEntry,
  type SyncRow,
  type SyncRunResult,
  type SyncTableConfig,
  type SyncTransport,
} from './types';

/**
 * Die Sync-Engine (eine für alle Module). Ablauf und Regeln: docs/SYNC.md, Abschnitte 3 und 4.
 *   1. UPLOAD   Outbox → Server, Tabellen in der angemeldeten Reihenfolge (Eltern vor Kindern)
 *   2. DOWNLOAD Änderungen seit dem letzten Stand → lokal, mit „last write wins“
 * Sicher bei Abbruch: Outbox-Einträge verschwinden erst nach bestätigtem Upload, der Stand
 * (cursor) wird erst nach erfolgreichem Speichern weitergesetzt.
 */

export type SyncEngineOptions = {
  db: HomebaseDB;
  transport: SyncTransport;
  /** in Upload-Reihenfolge: households → household_members → profiles → Moduldaten */
  tables: readonly SyncTableConfig[];
  /**
   * Alle Haushalte des Kontos (für Tabellen mit scope 'household'). Wird bei jedem Download neu gefragt,
   * also nach dem Download der Mitgliedschaften: Ein neuer Haushalt wird im selben Lauf geladen (Phase 7a).
   */
  getHouseholdIds: () => string[] | Promise<string[]>;
  /**
   * Läuft am Ende eines vollständig erfolgreichen Laufs, noch innerhalb der Sperre (kein zweiter Tab dazwischen).
   * Für das Aufräumen verlorener Haushalte (docs/SYNC.md 4e). Fehler hier machen den Lauf nicht kaputt.
   */
  afterSuccess?: () => Promise<void>;
  now?: () => number;
  uploadBatchSize?: number;
  downloadPageSize?: number;
};

export type SyncEngine = {
  /** Ein Lauf. Läuft schon einer, wird danach genau ein weiterer gestartet. */
  sync(options?: { manual?: boolean }): Promise<SyncRunResult>;
};

const SEVERITY: Record<ErrorKind, number> = { transient: 1, permanent: 2, offline: 3, auth: 4 };

function worse(a: ErrorKind | undefined, b: ErrorKind): ErrorKind {
  return !a || SEVERITY[b] > SEVERITY[a] ? b : a;
}

function asTransportError(error: unknown): TransportError {
  if (error instanceof TransportError) return error;
  if (error instanceof TypeError) return new TransportError('offline', error.message, { cause: error });
  return new TransportError('transient', error instanceof Error ? error.message : String(error), { cause: error });
}

/** Zeile für den Upload: Spalten, die nur der Server setzt, fallen weg. */
export function toUploadPayload(row: SyncRow): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...row };
  for (const col of SERVER_ONLY_COLUMNS) delete payload[col];
  return payload;
}

/**
 * Prüft die Upload-Reihenfolge: Jede Tabelle, auf die eine andere per Fremdschlüssel verweist
 * (`references`), muss in der Liste vorher stehen. Sonst würde z. B. ein offline angelegter Eintrag
 * vor seinem neuen Artikel hochgeladen und vom Server abgelehnt. Ein Fehler hier ist ein
 * Programmierfehler und fällt schon in den Tests auf (src/app/modules.test.ts).
 */
export function checkUploadOrder(tables: readonly SyncTableConfig[]): void {
  const seen = new Set<string>();
  for (const cfg of tables) {
    if (seen.has(cfg.name)) throw new Error(`Sync-Tabelle „${cfg.name}“ ist doppelt angemeldet.`);
    for (const [column, parent] of Object.entries(cfg.references ?? {})) {
      if (!seen.has(parent)) {
        throw new Error(
          `Sync-Reihenfolge falsch: „${cfg.name}.${column}“ verweist auf „${parent}“, ` +
            `aber „${parent}“ wird nicht vorher hochgeladen.`,
        );
      }
    }
    seen.add(cfg.name);
  }
}

/** Zeile vom Server prüfen; null = nicht verwendbar */
function readRow(cfg: SyncTableConfig, raw: unknown): SyncRow | null {
  const parsed = cfg.schema.safeParse(raw);
  return parsed.success && hasValidTimes(parsed.data) ? parsed.data : null;
}

export function createSyncEngine(options: SyncEngineOptions): SyncEngine {
  checkUploadOrder(options.tables);
  const {
    db,
    transport,
    tables,
    getHouseholdIds,
    now = () => Date.now(),
    uploadBatchSize = 200,
    downloadPageSize = 500,
  } = options;

  let running: Promise<SyncRunResult> | null = null;
  let again: { manual: boolean } | null = null;

  // ------------------------------------------------------------------------------------- Upload
  /**
   * Fehlversuch merken. `parentsPending`: Eine frühere Tabelle (Eltern) wartet selbst noch auf den
   * Upload. Dann ist der Fehler (meist Fremdschlüssel oder Rechte) erwartbar und zählt nicht als
   * Fehlversuch – der nächste Lauf versucht es einfach erneut (docs/SYNC.md, Abschnitt 3).
   */
  async function markFailed(entries: OutboxEntry[], error: TransportError, parentsPending: boolean) {
    // Offline/Sitzung abgelaufen: kein Fehlversuch der Daten, einfach später erneut.
    if (error.kind === 'offline' || error.kind === 'auth') return;
    await db.transaction('rw', db._outbox, async () => {
      for (const e of entries) {
        const current = await db._outbox.get([e.table, e.row_id]);
        if (!current) continue;
        const attempts = parentsPending ? current.attempts : current.attempts + 1;
        await db._outbox.put({
          ...current,
          attempts,
          next_attempt_at: parentsPending ? 0 : now() + backoffDelay(attempts),
          last_error: error.message,
          error_kind: error.kind,
        });
      }
    });
  }

  async function settleUploaded(
    cfg: SyncTableConfig,
    sent: SyncRow[],
    accepted: AcceptedRow[],
  ): Promise<{ uploaded: number; lostIds: string[] }> {
    const acceptedRows = new Map(accepted.map((r) => [r.id, r]));
    const lostIds: string[] = [];
    await db.transaction('rw', [db.rows(cfg.name), db._outbox, db._conflicts, ...collisionTables(cfg)], async () => {
      for (const row of sent) {
        const own = acceptedRows.get(row.id);
        // Uhr geht weit vor: Der Server hat die Zeit gekürzt. Übernehmen, sonst gölte die eigene Fassung hier für immer als neuer
        if (own && compareTs(own.updated_at, row.updated_at) < 0) {
          const local = await db.rows(cfg.name).get(row.id);
          if (local && compareTs(local.updated_at, row.updated_at) === 0) {
            await db.rows(cfg.name).update(row.id, { updated_at: own.updated_at });
          }
        }
        // Die eigene Fassung auf dem Server ist gesehen, sonst hielte sie der nächste Upload für eine fremde
        if (own?.server_updated_at && cfg.onCollision) {
          await db.rows(cfg.name).update(row.id, { server_updated_at: own.server_updated_at });
        }
        if (cfg.onCollision) await db._meta.delete(sentKey(cfg, row.id));
        if (!own) {
          // Knapp dazwischengekommen (nach checkUnseen): Die eigene Fassung würde gleich ersetzt
          await cfg.onCollision?.(db, row, null);
          // Der Server hat diese Fassung als älter verworfen → verlorener Konflikt
          lostIds.push(row.id);
          await db._conflicts.add({
            table: cfg.name,
            row_id: row.id,
            detected: 'upload',
            lost: row,
            winner_updated_at: null,
            at: new Date(now()).toISOString(),
          });
        }
        const entry = await db._outbox.get([cfg.name, row.id]);
        // Nur entfernen, wenn die Zeile während des Uploads nicht noch einmal geändert wurde
        if (entry && compareTs(entry.updated_at, row.updated_at) === 0) {
          await db._outbox.delete([cfg.name, row.id]);
        }
      }
    });
    return { uploaded: sent.length - lostIds.length, lostIds };
  }

  const sentKey = (cfg: SyncTableConfig, id: string) => `sync.sent:${cfg.name}:${id}`;

  /** Was `onCollision` zusätzlich in der Transaktion braucht */
  function collisionTables(cfg: SyncTableConfig) {
    return cfg.onCollision ? [db.rows(cfg.name), db.rows('household_members'), db._meta, db._files, db._file_deletes] : [];
  }

  /**
   * Nur für Tabellen mit `onCollision`: Vor dem Upload nachsehen, ob auf dem Server inzwischen eine Fassung liegt, die
   * dieses Gerät nie gesehen hat. Ist sie neuer, gilt sie (wie beim Download); sonst wird sie gemeldet, bevor die
   * eigene sie überschreibt. Rückgabe: die Zeilen, die weiter hochgeladen werden.
   */
  async function checkUnseen(cfg: SyncTableConfig, rows: SyncRow[], result: SyncRunResult): Promise<SyncRow[]> {
    if (!cfg.onCollision) return rows;
    const replaced = new Set<string>();
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const raw of await transport.fetchRows(cfg.name, [...byId.keys()])) {
      const server = readRow(cfg, raw);
      if (!server || !byId.has(server.id)) continue;
      // Während der Anfrage kann weitergeschrieben worden sein: Es zählt der jetzige Stand
      const mine = (await db.rows(cfg.name).get(server.id)) ?? byId.get(server.id)!;
      const sent = (await db._meta.get(sentKey(cfg, server.id)))?.value;
      const seen = mine.server_updated_at && compareTs(String(server.server_updated_at), mine.server_updated_at) <= 0;
      // Die eigene Fassung, deren Bestätigung verloren ging (danach kann hier weitergeschrieben worden sein)
      const own =
        compareTs(server.updated_at, mine.updated_at) === 0 ||
        (typeof sent === 'string' && compareTs(server.updated_at, sent) === 0);
      if (seen || own) {
        if (own) await db.rows(cfg.name).update(server.id, { server_updated_at: server.server_updated_at });
        continue;
      }
      if (compareTs(server.updated_at, mine.updated_at) > 0 && !cfg.keepPending?.(mine)) {
        const { conflicts, applied } = await applyServerRows(cfg, [server]);
        result.conflicts += conflicts;
        result.downloaded += applied;
        replaced.add(mine.id);
        continue;
      }
      await db.transaction('rw', [db._outbox, ...collisionTables(cfg)], async () => {
        const current = (await db.rows(cfg.name).get(server.id)) ?? mine;
        if ((await cfg.onCollision!(db, current, server)) === 'server') {
          await db.rows(cfg.name).put(server);
          await db._outbox.delete([cfg.name, server.id]);
          replaced.add(server.id);
          return;
        }
        // Gemerkt als gesehen: Scheitert der Upload, wird beim nächsten Versuch nichts doppelt gemeldet
        await db.rows(cfg.name).update(mine.id, { server_updated_at: server.server_updated_at });
      });
    }
    return rows.filter((r) => !replaced.has(r.id));
  }

  async function uploadRows(cfg: SyncTableConfig, due: SyncRow[], result: SyncRunResult): Promise<void> {
    let rows = await checkUnseen(cfg, due, result);
    // Während der Abfrage weitergeschrieben? Dann gleich den jetzigen Stand senden, mit ihm wurde auch verglichen
    if (cfg.onCollision) rows = (await db.rows(cfg.name).bulkGet(rows.map((r) => r.id))).filter((r) => r !== undefined);
    if (!rows.length) return;
    if (cfg.onCollision) await db._meta.bulkPut(rows.map((r) => ({ key: sentKey(cfg, r.id), value: r.updated_at })));
    const accepted = await transport.upsert(cfg.name, rows.map(toUploadPayload));
    const { uploaded, lostIds } = await settleUploaded(cfg, rows, accepted);
    result.uploaded += uploaded;
    result.conflicts += lostIds.length;
    if (lostIds.length) await pullRows(cfg, lostIds, result);
  }

  /** Lädt eine Tabelle hoch. Rückgabe 'failed': mindestens eine Zeile ging nicht durch. */
  async function uploadTable(
    cfg: SyncTableConfig,
    manual: boolean,
    parentsPending: boolean,
    result: SyncRunResult,
  ): Promise<'ok' | 'failed' | 'abort'> {
    const due = (await db._outbox.where('table').equals(cfg.name).toArray()).filter(
      (e) => manual || e.next_attempt_at <= now(),
    );
    let status: 'ok' | 'failed' | 'abort' = 'ok';

    for (let i = 0; i < due.length; i += uploadBatchSize) {
      const chunk = due.slice(i, i + uploadBatchSize);
      const local = await db.rows(cfg.name).bulkGet(chunk.map((e) => e.row_id));
      const rows: SyncRow[] = [];
      const orphaned: OutboxEntry[] = [];
      chunk.forEach((e, idx) => {
        const row = local[idx];
        if (row) rows.push(row);
        else orphaned.push(e);
      });
      if (orphaned.length) await db._outbox.bulkDelete(orphaned.map((e) => [e.table, e.row_id] as [string, string]));
      if (cfg.uploadable) {
        const blocked = rows.filter((row) => !cfg.uploadable!(row));
        if (blocked.length) {
          const abort = await restoreBlocked(cfg, blocked, result);
          if (abort) return 'abort';
          rows.splice(0, rows.length, ...rows.filter((row) => cfg.uploadable!(row)));
        }
      }
      if (!rows.length) continue;

      try {
        await uploadRows(cfg, rows, result);
      } catch (raw) {
        const error = asTransportError(raw);
        result.errorKind = worse(result.errorKind, error.kind);
        result.error = error;
        if (error.kind === 'offline' || error.kind === 'auth') {
          return 'abort';
        }
        if (error.kind === 'permanent' && rows.length > 1) {
          // Eine fehlerhafte Zeile soll nicht alle anderen blockieren: einzeln versuchen.
          for (const row of rows) {
            try {
              // Beim ersten Versuch schon durch die Server-Fassung ersetzt?
              if (cfg.onCollision && !(await db._outbox.get([cfg.name, row.id]))) continue;
              await uploadRows(cfg, [row], result);
            } catch (rawSingle) {
              const single = asTransportError(rawSingle);
              if (single.kind === 'offline' || single.kind === 'auth') return 'abort';
              result.errorKind = worse(result.errorKind, single.kind);
              await markFailed(
                chunk.filter((e) => e.row_id === row.id),
                single,
                parentsPending,
              );
              status = 'failed';
            }
          }
        } else {
          await markFailed(chunk, error, parentsPending);
          status = 'failed';
        }
      }
    }
    return status;
  }

  /**
   * Zeilen, die nicht hochgeladen werden dürfen (`uploadable`): nie senden. Stattdessen die Server-Fassung
   * holen und lokal zurückschreiben (die lokale Änderung wird als verlorener Konflikt protokolliert),
   * dann den Outbox-Eintrag entfernen. Kennt der Server die Zeile nicht (oder darf man sie nicht sehen),
   * verschwindet nur der Outbox-Eintrag. Offline: Eintrag bleibt, der nächste Lauf versucht es erneut.
   * Rückgabe true = Lauf abbrechen (offline oder Sitzung abgelaufen).
   */
  async function restoreBlocked(cfg: SyncTableConfig, blocked: SyncRow[], result: SyncRunResult): Promise<boolean> {
    let serverRows: SyncRow[];
    try {
      serverRows = await transport.fetchRows(
        cfg.name,
        blocked.map((r) => r.id),
      );
    } catch (raw) {
      const error = asTransportError(raw);
      result.errorKind = worse(result.errorKind, error.kind);
      result.error = error;
      return error.kind === 'offline' || error.kind === 'auth';
    }
    const byId = new Map<string, SyncRow>();
    for (const raw of serverRows) {
      const row = readRow(cfg, raw);
      if (row) byId.set(row.id, row);
    }
    await db.transaction('rw', db.rows(cfg.name), db._outbox, db._conflicts, async () => {
      for (const local of blocked) {
        const server = byId.get(local.id);
        if (server) {
          await db.rows(cfg.name).put(server);
          result.conflicts++;
          await db._conflicts.add({
            table: cfg.name,
            row_id: local.id,
            detected: 'upload',
            lost: local,
            winner_updated_at: server.updated_at,
            at: new Date(now()).toISOString(),
          });
        }
        await db._outbox.delete([cfg.name, local.id]);
      }
    });
    return false;
  }

  // ----------------------------------------------------------------------------------- Download
  /** Spielt Zeilen vom Server ein (Regeln: docs/SYNC.md, Abschnitt 4). Rückgabe: Anzahl Konflikte. */
  async function applyServerRows(
    cfg: SyncTableConfig,
    serverRows: SyncRow[],
    state?: { key: string; cursor: string | null },
  ) {
    let conflicts = 0;
    let applied = 0;
    const valid: SyncRow[] = [];
    for (const raw of serverRows) {
      const row = readRow(cfg, raw);
      if (row) valid.push(row);
      else console.error(`[HOMEBASE · Sync] ungültige Zeile in ${cfg.name} übersprungen`, raw);
    }

    const scope = [db.rows(cfg.name), db._outbox, db._conflicts, db._sync_state, ...collisionTables(cfg)];
    await db.transaction('rw', scope, async () => {
      for (const server of valid) {
        const local = await db.rows(cfg.name).get(server.id);
        const pending = await db._outbox.get([cfg.name, server.id]);
        if (!local) {
          await db.rows(cfg.name).put(server);
          applied++;
        } else if (!pending) {
          // Zeiten aus ferner Zukunft gibt es auf dem Server nicht mehr: Dann gilt immer dessen Fassung
          if (
            compareTs(server.updated_at, local.updated_at) >= 0 ||
            compareTs(local.updated_at, new Date(now() + MAX_AHEAD_MS).toISOString()) > 0
          ) {
            await db.rows(cfg.name).put(server);
            applied++;
          }
        } else if (cfg.keepPending?.(local)) {
          // Muss den Server auf jeden Fall erreichen (docs/SYNC.md 4b), auch wenn dessen Fassung neuer ist
        } else if (compareTs(local.updated_at, server.updated_at) > 0) {
          // Eigene wartende Änderung ist neuer → bleibt, gewinnt beim nächsten Upload
        } else {
          if (compareTs(local.updated_at, server.updated_at) < 0) await cfg.onCollision?.(db, local, server);
          await db.rows(cfg.name).put(server);
          await db._outbox.delete([cfg.name, server.id]);
          applied++;
          if (compareTs(local.updated_at, server.updated_at) < 0) {
            conflicts++;
            await db._conflicts.add({
              table: cfg.name,
              row_id: server.id,
              detected: 'download',
              lost: local,
              winner_updated_at: server.updated_at,
              at: new Date(now()).toISOString(),
            });
          }
        }
      }
      if (state) {
        await db._sync_state.put({
          table: state.key,
          cursor: state.cursor,
          last_success_at: new Date(now()).toISOString(),
        });
      }
    });
    return { conflicts, applied };
  }

  /** Gewinnende Fassungen nach einem verlorenen Upload sofort holen. */
  async function pullRows(cfg: SyncTableConfig, ids: string[], result: SyncRunResult) {
    // Eigener Fehlerbereich: Scheitert nur das Nachladen, ist der Upload trotzdem abgerechnet
    // (nicht erneut senden). Der normale Download holt die Fassung dann nach.
    try {
      const rows = await transport.fetchRows(cfg.name, ids);
      await applyServerRows(cfg, rows);
    } catch (raw) {
      const error = asTransportError(raw);
      result.errorKind = worse(result.errorKind, error.kind);
      result.error = error;
    }
  }

  /** Stand je Tabelle; bei Haushalts-Tabellen je Tabelle UND Haushalt (`items@<id>`), seit Phase 7a. */
  function stateKey(cfg: SyncTableConfig, householdId?: string): string {
    return householdId ? `${cfg.name}@${householdId}` : cfg.name;
  }

  async function downloadTable(cfg: SyncTableConfig, result: SyncRunResult): Promise<'ok' | 'abort'> {
    if (cfg.scope !== 'household') return downloadScope(cfg, undefined, result);
    for (const householdId of await getHouseholdIds()) {
      const status = await downloadScope(cfg, householdId, result);
      if (status === 'abort') return 'abort';
    }
    return 'ok';
  }

  async function downloadScope(
    cfg: SyncTableConfig,
    householdId: string | undefined,
    result: SyncRunResult,
  ): Promise<'ok' | 'abort'> {
    const key = stateKey(cfg, householdId);
    const state = await db._sync_state.get(key);
    let cursor = state?.cursor ?? null;
    const since = cursor ? minusMs(cursor, DOWNLOAD_OVERLAP_MS) : null;
    let after: { ts: string; id: string } | null = null;

    try {
      for (;;) {
        const page = await transport.fetchChanges(cfg.name, {
          since,
          after,
          limit: downloadPageSize,
          householdId: householdId ?? undefined,
        });
        for (const row of page) {
          const ts = row.server_updated_at;
          if (ts && (!cursor || compareTs(ts, cursor) > 0)) cursor = ts;
        }
        const { conflicts, applied } = await applyServerRows(cfg, page, { key, cursor });
        result.downloaded += applied;
        result.conflicts += conflicts;
        if (page.length < downloadPageSize) break;
        const last = page[page.length - 1]!;
        after = { ts: String(last.server_updated_at), id: last.id };
      }
    } catch (raw) {
      const error = asTransportError(raw);
      result.errorKind = worse(result.errorKind, error.kind);
      result.error = error;
      return error.kind === 'offline' || error.kind === 'auth' ? 'abort' : 'ok';
    }
    return 'ok';
  }

  // ------------------------------------------------------------------------------------- Lauf
  async function runOnce(manual: boolean): Promise<SyncRunResult> {
    const result: SyncRunResult = { ok: true, uploaded: 0, downloaded: 0, conflicts: 0 };

    let failed = false;
    for (const [index, cfg] of tables.entries()) {
      const earlier = tables.slice(0, index).map((t) => t.name);
      const parentsPending =
        earlier.length > 0 && (await db._outbox.where('table').anyOf(earlier).count()) > 0;
      const status = await uploadTable(cfg, manual, parentsPending, result);
      if (status === 'abort') return { ...result, ok: false };
      if (status === 'failed') failed = true;
    }

    for (const cfg of tables) {
      const status = await downloadTable(cfg, result);
      if (status === 'abort') return { ...result, ok: false };
    }

    result.ok = !result.errorKind && !failed;
    if (result.ok && options.afterSuccess) {
      await options.afterSuccess().catch((error: unknown) => console.error('[HOMEBASE · sync] Aufräumen', error));
    }
    return result;
  }

  async function withLock<T>(fn: () => Promise<T>): Promise<T> {
    // Web Locks: nur ein Lauf gleichzeitig, auch über mehrere Tabs desselben Kontos.
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (locks) return locks.request(`homebase-sync:${db.name}`, fn) as Promise<T>;
    return fn();
  }

  function sync({ manual = false }: { manual?: boolean } = {}): Promise<SyncRunResult> {
    if (running) {
      again = { manual: manual || (again?.manual ?? false) };
      return running;
    }
    running = (async () => {
      try {
        let result = await withLock(() => runOnce(manual));
        while (again) {
          const next = again;
          again = null;
          result = await withLock(() => runOnce(next.manual));
        }
        return result;
      } finally {
        running = null;
      }
    })();
    return running;
  }

  return { sync };
}

import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Realtime als ANSTOSS (Phase 7d, docs/SYNC.md Abschnitt 9).
 *
 * Die Datenbank schickt nach jeder Änderung in einem Haushalt ein kurzes Signal auf den privaten Kanal
 * „homebase:household:<id>“ (Migration 0013). Inhalt nur {t: Tabelle, s: Sitzung des Absenders}, keine Daten.
 * Die App startet daraufhin ihren normalen Sync-Lauf; Daten kommen weiter nur über die Sync-Engine.
 * Fällt Realtime aus, bleibt alles wie vorher (Sync alle 60 s, beim Öffnen, nach eigenen Änderungen).
 */

export const SIGNAL_DELAY_MS = 1_000;
export const TOPIC_PREFIX = 'homebase:household:';

export type HouseholdSignal = { t?: unknown; s?: unknown };

/** Verbindung zu einem Kanal (abstrakt, damit die Logik ohne Server testbar ist). */
export type SignalChannel = {
  close: () => void;
  /** false, wenn der Server den Kanal geschlossen oder abgelehnt hat (refresh öffnet ihn dann neu) */
  isAlive: () => boolean;
};

export type SignalAdapter = {
  /** Kanal eines Haushalts öffnen; jedes empfangene Signal ruft onSignal. */
  open: (householdId: string, onSignal: (signal: HouseholdSignal) => void) => SignalChannel;
  /** session_id der eigenen Anmeldung (für das Echo der eigenen Änderungen), null wenn unbekannt */
  ownSessionId: () => Promise<string | null>;
};

export type RealtimeSignals = {
  /** Kanäle an die aktuellen Mitgliedschaften anpassen (neue öffnen, verlorene schließen) */
  refresh: () => Promise<void>;
  /** alle Kanäle schließen (App im Hintergrund); refresh() öffnet sie wieder */
  pause: () => void;
  /** endgültig beenden (Abmelden, Konto wechseln) */
  stop: () => void;
  /** offene Kanäle (für Tests) */
  openHouseholds: () => string[];
};

export function createRealtimeSignals({
  adapter,
  getHouseholdIds,
  onSignal,
  delayMs = SIGNAL_DELAY_MS,
}: {
  adapter: SignalAdapter;
  getHouseholdIds: () => Promise<string[]>;
  /** wird höchstens einmal je delayMs aufgerufen, auch wenn viele Signale kommen */
  onSignal: () => void;
  delayMs?: number;
}): RealtimeSignals {
  const channels = new Map<string, SignalChannel>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let paused = false;
  let stopped = false;
  let generation = 0;

  const receive = (signal: HouseholdSignal) => {
    if (stopped || paused) return;
    void adapter
      .ownSessionId()
      .catch(() => null)
      .then((own) => {
        // eigenes Echo: diese Änderung hat das Gerät gerade selbst hochgeladen
        if (own && typeof signal.s === 'string' && signal.s === own) return;
        if (stopped || paused) return;
        clearTimeout(timer);
        timer = setTimeout(onSignal, delayMs);
      });
  };

  const closeAll = () => {
    for (const channel of channels.values()) channel.close();
    channels.clear();
    clearTimeout(timer);
  };

  return {
    async refresh() {
      if (stopped) return;
      paused = false;
      const mine = ++generation;
      const wanted = new Set(await getHouseholdIds());
      // Während des Wartens pausiert, beendet oder ein neuerer Abgleich gestartet? Dann nichts tun.
      if (stopped || paused || mine !== generation) return;
      for (const [id, channel] of channels) {
        if (!wanted.has(id) || !channel.isAlive()) {
          channel.close();
          channels.delete(id);
        }
      }
      for (const id of wanted) {
        if (!channels.has(id)) channels.set(id, adapter.open(id, receive));
      }
    },
    pause() {
      paused = true;
      generation++;
      closeAll();
    },
    stop() {
      stopped = true;
      generation++;
      closeAll();
    },
    openHouseholds: () => [...channels.keys()],
  };
}

/** session_id steht im Zugangs-Token (JWT) der Anmeldung. */
export function sessionIdFromToken(token: string | null | undefined): string | null {
  if (!token) return null;
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const value = (JSON.parse(json) as { session_id?: unknown }).session_id;
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

/** Echte Verbindung über Supabase Realtime (Broadcast, private Kanäle). */
export function createSupabaseSignalAdapter(supabase: SupabaseClient): SignalAdapter {
  let ownSession: string | null = null;
  return {
    open(householdId, onSignal) {
      const channel = supabase.channel(TOPIC_PREFIX + householdId, { config: { private: true } });
      let closed = false;
      let alive = true;
      // Private Kanäle brauchen das aktuelle Zugangs-Token (die Regel prüft die Mitgliedschaft)
      void supabase.realtime
        .setAuth()
        .catch(() => undefined)
        .then(() => {
          if (closed) return;
          channel.on('broadcast', { event: 'changed' }, (message) => onSignal((message.payload ?? {}) as HouseholdSignal));
          channel.subscribe((status) => {
            // geschlossen, abgelehnt oder Zeitüberschreitung (z. B. abgelaufenes Token nach dem Ruhezustand):
            // beim nächsten Abgleich neu öffnen
            if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') alive = false;
            else if (status === 'SUBSCRIBED') alive = true;
          });
        });
      return {
        isAlive: () => alive,
        close() {
          closed = true;
          alive = false;
          void supabase.removeChannel(channel);
        },
      };
    },
    async ownSessionId() {
      // Die session_id bleibt bei der Token-Erneuerung gleich; neu lesen nur, solange sie fehlt
      if (ownSession) return ownSession;
      const { data } = await supabase.auth.getSession();
      ownSession = sessionIdFromToken(data.session?.access_token);
      return ownSession;
    },
  };
}

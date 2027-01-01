import { useEffect, useRef } from 'react';
import { isHeld } from './unsaved';

/**
 * Zurück-Geste und Zurück-Taste schließen zuerst das offene Blatt oder Fenster, statt die Seite darunter zu verlassen (docs/ARCHITEKTUR.md
 * „Zurück-Taste“). Eingebaut in `Sheet` und `Dialog`. Beim Öffnen kommt nichts in den Verlauf: Ein Schritt zurück wird abgefangen, wieder
 * vorgegangen und erst dann das Blatt geschlossen. Der Router merkt davon nichts, und Blätter mit Rückfrage fragen wie beim X.
 */
type State = { idx?: number } | null;
type Win = Pick<Window, 'history' | 'addEventListener' | 'setTimeout' | 'clearTimeout'> & { location?: Pick<Location, 'hash'> };

/** Adresse, die nicht die App selbst geöffnet hat; darauf hört shared/push/PushListener.tsx */
export const OPEN_EVENT = 'homebase-open';
type Outside = { held: () => boolean; open: (path: string) => void };

/** So lange wird höchstens auf den eigenen Schritt gewartet */
const WAIT_MS = 500;

export function createBackCloses(win: Win, outside?: Outside) {
  const open: { idx: number; close: () => void }[] = [];
  /** Der nächste Schritt kommt von der App selbst (`navigate(-1)`), nicht von der Zurück-Taste */
  let own = false;
  let ownTimer = 0;
  let returning: { idx: number; close: () => void } | null = null;
  let returnTimer = 0;
  /** Ziel von außen, das auf das offene Blatt warten muss */
  let later: string | null = null;
  let laterTimer = 0;
  const index = () => (win.history.state as State)?.idx;
  const go = win.history.go.bind(win.history);

  const byApp = (steps: number) => {
    own = true;
    win.clearTimeout(ownTimer);
    ownTimer = win.setTimeout(() => (own = false), WAIT_MS);
    go(steps);
  };
  win.history.go = (steps = 0) => byApp(steps);
  win.history.back = () => byApp(-1);

  const finish = () => {
    win.clearTimeout(returnTimer);
    const { close } = returning!;
    returning = null;
    close();
  };

  const openLater = () => {
    win.clearTimeout(laterTimer);
    const path = later!;
    later = null;
    outside?.open(path);
  };

  // Muss vor dem Router laufen, deshalb `capture` und die Anmeldung in main.tsx
  win.addEventListener(
    'popstate',
    (event) => {
      const now = index();
      if (later !== null) {
        event.stopImmediatePropagation();
        openLater();
        return;
      }
      // iPhone und iPad öffnen die Adresse einer angetippten Meldung selbst, am Service Worker vorbei. Solche Schritte haben keine Nummer
      if (now === undefined && outside?.held()) {
        event.stopImmediatePropagation();
        later = win.location?.hash.slice(1) || '/';
        laterTimer = win.setTimeout(openLater, WAIT_MS);
        go(-1);
        return;
      }
      if (returning) {
        event.stopImmediatePropagation();
        if (now === returning.idx) finish();
        else if (now !== undefined) go(returning.idx - now);
        return;
      }
      if (own) {
        own = false;
        win.clearTimeout(ownTimer);
        // Ein Blatt, das schon während des Schritts aufging, gehört zur Seite, auf der man jetzt ist
        if (now !== undefined) for (const entry of open) entry.idx = Math.min(entry.idx, now);
        return;
      }
      const top = open.at(-1);
      // Liegt über dem Blatt noch ein eigener Verlaufsschritt (z. B. ein Foto), gilt Zurück dem
      if (!top || now === undefined || now >= top.idx) return;
      event.stopImmediatePropagation();
      returning = top;
      returnTimer = win.setTimeout(finish, WAIT_MS);
      go(top.idx - now);
    },
    { capture: true },
  );

  return {
    /** Meldet ein offenes Blatt an; die Rückgabe meldet es ab */
    add(close: () => void): () => void {
      const entry = { idx: index() ?? 0, close };
      open.push(entry);
      return () => void open.splice(open.indexOf(entry), 1);
    },
    /** Unter der offenen Seite wurde ein Verlaufsschritt eingefügt (homeEntry.ts) */
    shift(steps: number): void {
      for (const entry of open) entry.idx += steps;
    },
  };
}

export const backCloses = typeof window === 'undefined' ? null : createBackCloses(window, { held: isHeld, open: (path) => window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: path })) });

/** `active`: offen und ohne eigenen Verlaufsschritt */
export function useBackCloses(active: boolean, close: () => void): void {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => (active ? backCloses?.add(() => latest.current()) : undefined), [active]);
}

import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { backCloses } from './backCloses';

/**
 * Auf Handy und iPad liegt „Start“ im Verlauf immer unter dem offenen Bereich: Die Zurück-Geste schließt erst Blatt oder Einzelansicht und führt dann
 * zur Startseite, das Haus-Symbol jederzeit direkt dorthin (docs/ARCHITEKTUR.md „Startseite“). `idx` ist die Nummer, die der Router
 * jedem Verlaufsschritt gibt; gemerkt wird die der Startseite, je Tab.
 */
const KEY = 'homebase.homeIdx';

type State = { idx?: number; usr?: { overlay?: string } | null; key?: string } | null;
type Win = Pick<Window, 'history' | 'location' | 'sessionStorage'>;

const indexNow = (win: Win) => (win.history.state as State)?.idx ?? 0;

/** Nummer der Startseite, sofern sie unter dem jetzigen Schritt liegt */
function homeBelow(win: Win): number | null {
  try {
    const saved = win.sessionStorage.getItem(KEY);
    return saved !== null && Number(saved) < indexNow(win) ? Number(saved) : null;
  } catch {
    return null;
  }
}

function remember(win: Win, idx: number): void {
  try {
    win.sessionStorage.setItem(KEY, String(idx));
  } catch {
    // ohne Speicher: Das Haus ersetzt dann den offenen Bereich
  }
}

/** Merkt sich die Startseite. `insert`: Wurde die App direkt in einem Bereich geöffnet (Link, Neuladen), den Start darunterlegen */
export function trackHome(win: Win, insert: boolean): void {
  const state = win.history.state as State;
  const hash = win.location.hash || '#/';
  if (hash === '#/') {
    // Ein Blatt über der Startseite ist ein eigener Schritt, gemeint ist der darunter
    if (!state?.usr?.overlay) remember(win, indexNow(win));
    return;
  }
  if (!insert || homeBelow(win) !== null) return;
  const idx = indexNow(win);
  // Am Router vorbei, sonst würde kurz die Startseite gezeichnet. Er liest `idx` bei jedem Schritt neu.
  win.history.replaceState({ usr: null, key: 'home', idx }, '', '#/');
  win.history.pushState({ ...state, idx: idx + 1 }, '', hash);
  remember(win, idx);
  backCloses?.shift(1);
}

/** Liegt die Übersicht des Bereichs unter dieser Unteransicht? Bei direkt geöffneter Adresse liegt dort nichts oder nur der Start */
export function hasListBelow(): boolean {
  return indexNow(window) > 0 && stepsHome(window) !== -1;
}

/** Wie viele Schritte zurück bis zur Startseite; null = sie liegt nicht darunter */
export function stepsHome(win: Win): number | null {
  const home = homeBelow(win);
  return home === null ? null : home - indexNow(win);
}

/** Im App-Rahmen, genau einmal */
export function useTrackHome(insert: boolean): void {
  const { key } = useLocation();
  useEffect(() => trackHome(window, insert), [key, insert]);
}

/** Zur Startseite, ohne sie ein zweites Mal in den Verlauf zu legen: „Zurück“ führt danach aus der App */
export function useGoHome(): () => void {
  const navigate = useNavigate();
  return useCallback(() => {
    const steps = stepsHome(window);
    if (steps === null) void navigate('/', { replace: true });
    else void navigate(steps);
  }, [navigate]);
}

import { createContext, useContext, useEffect, useRef } from 'react';

/** Was ein Blatt oder Fenster seinem Inhalt anbietet (`shared/ui/unsaved-guard.tsx`) */
export type UnsavedGuard = {
  /** Meldet Ungespeichertes an; die Rückgabe meldet es wieder ab */
  mark: () => () => void;
  /** Führt `leave` aus, bei Ungespeichertem erst nach „Verwerfen“ */
  leave: (leave: () => void) => void;
};

export const UnsavedContext = createContext<UnsavedGuard | null>(null);

/** Vergleicht mit dem Stand beim Öffnen. `null` = gerade nichts zu verlieren; danach zählt der nächste Stand als neuer Anfang. */
export function createComparison() {
  let start: string | null = null;
  return (value: unknown): boolean => {
    if (value === null) {
      start = null;
      return false;
    }
    const now = JSON.stringify(value);
    start ??= now;
    return now !== start;
  };
}

/** Offene Blätter, in denen etwas eingegeben wurde */
let held = 0;
let waiting: (() => void) | null = null;

export const isHeld = () => held > 0;

function runWaiting() {
  if (held || !waiting) return;
  const next = waiting;
  waiting = null;
  next();
}

/** Ein Blatt meldet sich an, bis es zu ist, auch nach dem Speichern: Oft zeigt es dann noch etwas (Einladungscode) */
export function holdSheet(): () => void {
  held++;
  return () => {
    held--;
    setTimeout(runWaiting);
  };
}

/** Eine angetippte Meldung öffnet ihre Seite erst, wenn kein solches Blatt mehr offen ist. Rückgabe: ob es gleich ging */
export function whenSaved(next: () => void): boolean {
  waiting = next;
  runWaiting();
  return waiting === null;
}

/**
 * Jedes Formular in einem Blatt oder Fenster ruft das mit allen seinen Feldern auf. Weicht etwas vom Stand beim Öffnen ab, fragt das Blatt
 * vor dem Schließen „Änderungen verwerfen?“ (docs/DESIGN.md §4). `typed`: Es kam schon Getipptes mit, z. B. aus der Eingabezeile.
 * Auf einer Seite ohne Blatt tut es nichts.
 */
export function useUnsaved(value: unknown, typed = false): void {
  const guard = useContext(UnsavedContext);
  const compare = useRef<ReturnType<typeof createComparison>>(null);
  compare.current ??= createComparison();
  const dirty = compare.current(value) || (typed && value !== null);
  useEffect(() => (dirty ? guard?.mark() : undefined), [dirty, guard]);
}

/** Für Knöpfe, die im Blatt den Inhalt wechseln und Getipptes dabei wegwerfen würden */
export function useLeaveUnsaved(): (leave: () => void) => void {
  const guard = useContext(UnsavedContext);
  return (leave) => (guard ? guard.leave(leave) : leave());
}

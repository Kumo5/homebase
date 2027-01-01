import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { t } from '@/shared/i18n';
import { useBackCloses } from '@/shared/lib/backCloses';
import { holdSheet, UnsavedContext, type UnsavedGuard } from '@/shared/lib/unsaved';
import { ConfirmDialog } from './confirm-dialog';

/**
 * Gemeinsames Schließen von `Sheet` und `Dialog`: X, Abbrechen, Tippen daneben, Esc und die Zurück-Geste nehmen denselben Weg. Hat ein
 * Formular darin Ungespeichertes gemeldet (`useUnsaved`), wird vorher gefragt. Schließt die Seite das Blatt selbst, z. B. nach dem
 * Speichern, geht das ohne Frage.
 */
export function useUnsavedGuard({
  open,
  ownStep,
  locked,
  onOpenChange,
}: {
  open: boolean | undefined;
  ownStep: boolean;
  locked: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [marks, setMarks] = useState(0);
  /** Was nach „Verwerfen“ geschieht. Bleibt nach der Antwort stehen, damit das Fenster ausblenden kann */
  const [asked, setAsked] = useState<{ leave: () => void } | null>(null);
  const [asking, setAsking] = useState(false);
  const dirty = marks > 0;

  // Nichts mehr zu fragen: gespeichert oder gerade gesperrt
  useEffect(() => {
    if (!open || !dirty || locked) setAsking(false);
  }, [open, dirty, locked]);

  // Auch wer nichts geändert, aber etwas ausgelöst hat (gesperrt), sieht danach vielleicht ein Ergebnis, das nur einmal da ist (Einladungscode)
  const busy = dirty || locked;
  const [touched, setTouched] = useState(false);
  useEffect(() => setTouched((before) => Boolean(open) && (before || busy)), [open, busy]);
  const holding = Boolean(open) && (busy || touched);
  useEffect(() => (holding ? holdSheet() : undefined), [holding]);

  const leave = (next: () => void) => {
    if (locked) return;
    if (!dirty) return next();
    setAsked({ leave: next });
    setAsking(true);
  };
  const change = (next: boolean) => (next ? onOpenChange?.(true) : leave(() => onOpenChange?.(false)));
  // Auch Blätter mit eigenem Verlaufsschritt: Bei Ungespeichertem darf Zurück sie nicht einfach schließen
  useBackCloses(Boolean(open) && (!ownStep || dirty), () => change(false));

  const mark = useMemo(
    () => () => {
      setMarks((n) => n + 1);
      return () => setMarks((n) => n - 1);
    },
    [],
  );
  const guard = useMemo<UnsavedGuard>(() => ({ mark, leave }), [mark, dirty, locked]);
  const wrap = (children: ReactNode) => (
    <UnsavedContext value={guard}>
      {children}
      {asked ? (
        <ConfirmDialog
          open={asking && Boolean(open)}
          onOpenChange={setAsking}
          title={t('unsaved.title')}
          description={t('unsaved.text')}
          cancelLabel={t('unsaved.keep')}
          confirmLabel={t('unsaved.discard')}
          destructive
          onConfirm={asked.leave}
        />
      ) : null}
    </UnsavedContext>
  );
  return { change, wrap };
}

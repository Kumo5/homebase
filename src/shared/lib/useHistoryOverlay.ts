import { useCallback, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';

type OverlayState = { overlay?: string } | null;

/**
 * Blatt oder Bearbeiten-Ansicht als eigener Verlaufsschritt: Die Zurück-Taste schließt sie, statt die Seite zu
 * verlassen. Die Adresse bleibt gleich. Ist gerade `replaces` offen, tritt sie an dessen Stelle.
 */
export function useHistoryOverlay(name: string, replaces?: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const current = (location.state as OverlayState)?.overlay;
  const open = current === name;
  const replace = Boolean(current) && current === replaces;
  const closing = useRef(false);
  useEffect(() => {
    closing.current = false;
  }, [location.key]);

  const { pathname, search } = location;
  const show = useCallback(() => {
    if (!open) void navigate({ pathname, search }, { replace, state: { overlay: name } });
  }, [open, replace, navigate, pathname, search, name]);

  const hide = useCallback(() => {
    // Zweimal schnell getippt darf nicht zwei Schritte zurückgehen
    if (!open || closing.current) return;
    closing.current = true;
    if ((window.history.state as { idx?: number } | null)?.idx) void navigate(-1);
    else void navigate({ pathname, search }, { replace: true });
  }, [open, navigate, pathname, search]);

  return { open, show, hide };
}

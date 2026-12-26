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
  const open = (location.state as OverlayState)?.overlay === name;
  const closing = useRef(false);
  useEffect(() => {
    closing.current = false;
  }, [location.key]);

  const { pathname, search } = location;
  const show = useCallback(() => {
    // Aus dem Verlauf statt aus dem gezeichneten Stand: Der hinkt nach, wenn eine Handlung gleich auf die nächste folgt
    const current = (window.history.state as { usr?: OverlayState } | null)?.usr?.overlay;
    const replace = current !== undefined && current === replaces;
    if (current !== name) void navigate({ pathname, search }, { replace, state: { overlay: name } });
  }, [replaces, navigate, pathname, search, name]);

  const hide = useCallback(() => {
    // Zweimal schnell getippt darf nicht zwei Schritte zurückgehen
    if (!open || closing.current) return;
    closing.current = true;
    if ((window.history.state as { idx?: number } | null)?.idx) void navigate(-1);
    else void navigate({ pathname, search }, { replace: true });
  }, [open, navigate, pathname, search]);

  return { open, show, hide };
}

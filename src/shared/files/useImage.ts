import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useData } from '@/shared/sync/DataProvider';
import { DOWNLOAD_RETRY_MS } from './fileSync';

/**
 * Adresse zum Anzeigen eines Bildes (Objekt-URL aus der lokalen Kopie) oder null.
 * Hat das Gerät das Bild noch nicht, wird es im Hintergrund geladen; bis dahin (und offline) null,
 * die Oberfläche zeigt dann ihr Ersatzsymbol. Klappt das Laden nicht (Datei noch nicht auf dem Server),
 * wird es nach DOWNLOAD_RETRY_MS erneut versucht, solange das Bild angezeigt wird.
 * `onDemand` (Aufnahmen): nichts von selbst laden, das kostet Datenvolumen; das macht erst der Tipp auf „Abspielen“.
 */
export function useImage(path: string | null | undefined, onDemand = false): string | null {
  const { db, files } = useData();
  // null = geprüft, nicht vorhanden; undefined = wird noch gelesen
  const entry = useLiveQuery(async () => (path ? ((await db._files.get(path)) ?? null) : null), [db, path]);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  useEffect(() => {
    if (!path || entry !== null || !online || onDemand) return;
    void files.ensureLocal(path);
    // fehlt das Bild danach noch, später erneut versuchen (entry wechselt dann nicht von selbst)
    const timer = window.setTimeout(() => setAttempt((n) => n + 1), DOWNLOAD_RETRY_MS + 1000);
    return () => window.clearTimeout(timer);
  }, [path, entry, online, files, attempt, onDemand]);

  return useObjectUrl(entry ? entry.data : null, entry ? entry.type : null, entry?.path);
}

/** Vorschau eines Bildes, das noch nicht gespeichert ist (z. B. im Dialog vor „Speichern“) */
export function useDraftPreview(data: ArrayBuffer | null, type: string | null): string | null {
  return useObjectUrl(data, type);
}

/**
 * Objekt-URL im Effekt anlegen und dort wieder freigeben (verträgt das doppelte Ausführen im StrictMode).
 * Unter demselben Pfad liegt immer dieselbe Datei: Die Adresse bleibt, auch wenn nur der Vermerk „hochgeladen“ dazukommt. Sonst
 * bräche eine Aufnahme dabei mitten im Abspielen ab.
 */
function useObjectUrl(data: ArrayBuffer | null, type: string | null, path?: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!data || !type) {
      setUrl(null);
      return;
    }
    const created = URL.createObjectURL(new Blob([data], { type }));
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [path ?? data, type]);
  return url;
}

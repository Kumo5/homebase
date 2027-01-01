import { useEffect, useLayoutEffect, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { notify } from '@/shared/ui/notify';

/** Was eine Meldung öffnet: Zusatz in der Adresse und Tabelle */
const TARGETS = { termin: 'calendar_events', aufgabe: 'tasks' } as const;
/** So lange darf der Abgleich dauern: Fehlt der Eintrag noch, lohnt das Warten, sonst geht es nur um den neuesten Stand */
const WAIT_MISSING_MS = 8000;
const WAIT_KNOWN_MS = 1000;

/**
 * Adressen aus einer Meldung nennen ihren Haushalt (`&haushalt=<id>`, src/app/push/now.ts). Erst wechseln und abgleichen, dann die Seite zeigen: Sonst
 * suchte sie den Eintrag im falschen Haushalt, oder er wäre noch gar nicht auf dem Gerät.
 */
export function HouseholdGate({ children }: { children: ReactNode }) {
  const { db, households, switchHousehold, syncNow } = useData();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('haushalt');
  /** Jede angetippte Meldung genau einmal, auch wenn dazwischen neu gezeichnet wird */
  const address = wanted === null ? null : params.toString();

  useLayoutEffect(() => {
    if (wanted !== null && households.some((h) => h.id === wanted)) switchHousehold(wanted);
  }, [wanted, households, switchHousehold]);

  useEffect(() => {
    if (address === null) return;
    let left = false;
    void (async () => {
      const target = Object.entries(TARGETS).find(([key]) => params.has(key));
      if (target) {
        const [key, table] = target;
        const here = async () => {
          const row = await db.rows(table).get(params.get(key)!);
          return Boolean(row && !row.deleted_at);
        };
        const wait = (await here()) ? WAIT_KNOWN_MS : WAIT_MISSING_MS;
        if (navigator.onLine && !left) await Promise.race([syncNow(), new Promise((done) => setTimeout(done, wait))]);
        if (!left && !(await here())) notify.important(t('push.missing'));
      }
      if (left) return;
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('haushalt');
          return next;
        },
        { replace: true },
      );
    })().catch(() => left || setParams({}, { replace: true }));
    return () => {
      left = true;
    };
    // Nur die Adresse zählt: Der Rest wechselt bei jedem Zeichnen und begänne das Warten von vorn
  }, [address]);

  return wanted === null ? children : <LoadingScreen label={t('push.opening')} />;
}

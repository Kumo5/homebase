import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ownDisplayName } from '@/shared/household/households';
import { greeting } from '@/shared/lib/greeting';
import { useIsPhone } from '@/shared/lib/useMediaQuery';
import { useLayout } from '@/shared/modules/LayoutProvider';
import { useData } from '@/shared/sync/DataProvider';
import { PhoneHome } from '../components/PhoneHome';
import { TilesHome } from '../components/TilesHome';

/** Uhrzeit, die mitläuft: Die App bleibt am Handy oft tagelang offen */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => document.visibilityState === 'visible' && setNow(new Date());
    const timer = setInterval(update, 60_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return now;
}

/** Startseite: am Handy Symbole wie auf einem Homescreen, auf iPad und PC Kacheln. Die Anordnung ist getrennt gespeichert. */
export default function DashboardPage() {
  const now = useNow();
  const { db, userId, householdId } = useData();
  const { layout } = useLayout();
  const displayName = useLiveQuery(() => ownDisplayName(db, householdId, userId), [db, householdId, userId]);
  // Solange der Name noch gelesen wird, bleibt der Platz frei, sonst spränge die Zeile
  const title = layout.name || displayName !== undefined ? greeting(now, layout.name ?? displayName ?? null) : '\u00a0';
  return useIsPhone() ? <PhoneHome now={now} title={title} /> : <TilesHome now={now} title={title} />;
}

import { useEffect, useState } from 'react';
import { useIsPhone } from '@/shared/lib/useMediaQuery';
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

/** Startseite: am Handy Symbole und Widgets wie auf einem Homescreen, auf iPad und PC Kacheln. Die Anordnung ist getrennt gespeichert. */
export default function DashboardPage() {
  const now = useNow();
  return useIsPhone() ? <PhoneHome now={now} /> : <TilesHome now={now} />;
}

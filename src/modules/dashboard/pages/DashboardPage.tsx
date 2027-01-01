import { useEffect, useState } from 'react';
import { useIsApp } from '@/shared/lib/useMediaQuery';
import { FirstIntro } from '@/shared/welcome/Intro';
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

/** Startseite: auf Handy und iPad Symbole und Widgets wie auf einem Homescreen, am PC Kacheln. Die Anordnung ist getrennt gespeichert. */
export default function DashboardPage() {
  const now = useNow();
  const isApp = useIsApp();
  return (
    <>
      {isApp ? <PhoneHome now={now} /> : <TilesHome now={now} />}
      <FirstIntro />
    </>
  );
}

import { useEffect, useState } from 'react';
import { localToday } from './days';

/** Heutiges lokales Datum; springt nach Mitternacht weiter (Prüfung jede Minute und beim Zurückkehren zur App) */
export function useToday(): string {
  const [today, setToday] = useState(() => localToday());
  useEffect(() => {
    const update = () => setToday(localToday());
    const timer = window.setInterval(update, 60_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return today;
}

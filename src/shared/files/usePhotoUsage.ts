import { useEffect, useState } from 'react';
import { reportError } from '@/shared/errors/errors';
import { getSupabase } from '@/shared/supabase/client';
import { useData } from '@/shared/sync/DataProvider';
import { storageUsage } from './supabaseFiles';

/** Platz aller Bilder, die man sehen darf, in Byte. undefined = wird ermittelt, null = gerade nicht zu ermitteln (offline) */
export function usePhotoUsage(): number | null | undefined {
  const { households, userId } = useData();
  const ids = households.map((h) => h.id).sort().join();
  const [bytes, setBytes] = useState<number | null>();
  useEffect(() => {
    let gone = false;
    if (!navigator.onLine) return setBytes(null);
    setBytes(undefined);
    storageUsage(getSupabase(), ids.split(',').filter(Boolean), userId)
      .then((sum) => !gone && setBytes(sum))
      .catch((error: unknown) => {
        reportError(error, 'Speicherplatz der Fotos');
        if (!gone) setBytes(null);
      });
    return () => {
      gone = true;
    };
  }, [ids, userId]);
  return bytes;
}

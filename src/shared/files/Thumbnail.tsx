import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { useImage } from './useImage';

/**
 * Kleines Bild (Vorschau in Listen). Ist das Bild (noch) nicht auf dem Gerät, erscheint `fallback`
 * (z. B. das Kategorie-Symbol) oder nichts. Rein dekorativ: der Name steht immer daneben.
 */
export function Thumbnail({
  path,
  className,
  fallback = null,
}: {
  path: string | null | undefined;
  className?: string;
  fallback?: ReactNode;
}) {
  const url = useImage(path);
  if (!url) return <>{fallback}</>;
  return <img src={url} alt="" aria-hidden className={cn('shrink-0 rounded-lg object-cover', className)} />;
}

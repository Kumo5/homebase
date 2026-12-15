import { Thumbnail } from '@/shared/files/Thumbnail';
import { cn } from '@/shared/lib/utils';
import { categoryIcon } from './icons';

/**
 * Bild der Kategorie (eigenes Bild, Phase 3d) oder ihr Symbol. Das Symbol bleibt in der Zeile gespeichert:
 * Ohne Bild (oder solange es noch lädt) erscheint wieder das Symbol.
 *   sm: in Überschriften (Symbol 16 px, Bild 24 px)
 *   md: in der Verwaltung (Kachel 36 px)
 */
export function CategoryAvatar({
  category,
  size = 'sm',
}: {
  category: { icon?: string | null; image_path?: string | null } | null | undefined;
  size?: 'sm' | 'md';
}) {
  const Icon = categoryIcon(category?.icon);
  if (size === 'md') {
    return (
      <Thumbnail
        path={category?.image_path}
        className="size-9"
        fallback={
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-mod-shopping/12 text-mod-shopping">
            <Icon aria-hidden className="size-5" />
          </span>
        }
      />
    );
  }
  return (
    <Thumbnail
      path={category?.image_path}
      className={cn('-my-1 size-6 rounded-md')}
      fallback={<Icon aria-hidden className="size-4 shrink-0 text-mod-shopping" strokeWidth={2} />}
    />
  );
}

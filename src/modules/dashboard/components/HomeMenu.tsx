import { EyeOff, Pencil } from 'lucide-react';
import { t } from '@/shared/i18n';
import { phoneSizes, type PhoneSize } from '@/shared/modules/layout';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import type { PhoneItem } from './HomeCell';

/** Worauf lange gedrückt wurde und wo es auf dem Bildschirm steht */
export type MenuTarget = { id: string; box: DOMRect };

/** Kleines Menü nach langem Drücken auf ein Element der Startseite. Alles darin geht auch über „Startseite bearbeiten“. */
export function HomeMenu({
  open,
  target,
  item,
  size,
  roomy,
  onClose,
  onSize,
  onHide,
  onEdit,
}: {
  open: boolean;
  target: MenuTarget | null;
  item: PhoneItem | null;
  size: PhoneSize | null;
  roomy: boolean;
  onClose: () => void;
  onSize: (size: PhoneSize) => void;
  onHide: () => void;
  onEdit: () => void;
}) {
  if (!target || !item || !size) return null;
  const sizes = phoneSizes(item, roomy);
  const { left, top, width, height } = target.box;
  return (
    <DropdownMenu open={open} onOpenChange={(next) => !next && onClose()}>
      {/* Unsichtbarer Anker an der Stelle des Elements */}
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none fixed" style={{ left, top, width, height }} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" sideOffset={8} collisionPadding={16} className="min-w-60 p-2" onCloseAutoFocus={(event) => event.preventDefault()}>
        <DropdownMenuLabel className="text-[15px] font-semibold">{t(item.title)}</DropdownMenuLabel>
        {sizes.length > 1 ? (
          <>
            <DropdownMenuRadioGroup aria-label={t('home.menu.size')} value={size} onValueChange={(next) => onSize(next as PhoneSize)}>
              {sizes.map((value) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  {t(`home.size.${value}`)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem onSelect={onHide}>
          <EyeOff aria-hidden />
          {t('home.menu.hide')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={(event) => {
            // Das Bearbeiten tritt an die Stelle des Menüs; schlösse es sich vorher selbst, ginge es im Verlauf einen Schritt zu weit zurück
            event.preventDefault();
            onEdit();
          }}
        >
          <Pencil aria-hidden />
          {t('home.edit')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

import {
  Baby,
  Bath,
  Bed,
  Bike,
  BookOpen,
  BriefcaseBusiness,
  Car,
  CookingPot,
  DoorOpen,
  Dumbbell,
  FileText,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  Laptop,
  Lightbulb,
  Mail,
  Music,
  Palette,
  PawPrint,
  Phone,
  Plane,
  Sofa,
  SprayCan,
  Sprout,
  Tag,
  Toilet,
  Trash2,
  Trees,
  Users,
  Wallet,
  WashingMachine,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { TextKey } from '@/shared/i18n';
import { own } from '@/shared/lib/own';
import { cn } from '@/shared/lib/utils';
import { colorClasses } from '@/shared/ui/colors';
import type { CategoryRow } from '../data/tables';

/** Symbole der Aufgaben-Kategorien (Spalte `icon`), in der Reihenfolge der Auswahl. Unbekannte zeigen ein Etikett. */
const ICONS: Record<string, LucideIcon> = {
  house: House,
  'graduation-cap': GraduationCap,
  palette: Palette,
  wallet: Wallet,
  'cooking-pot': CookingPot,
  bath: Bath,
  toilet: Toilet,
  sofa: Sofa,
  bed: Bed,
  'door-open': DoorOpen,
  trees: Trees,
  'spray-can': SprayCan,
  'washing-machine': WashingMachine,
  trash: Trash2,
  sprout: Sprout,
  wrench: Wrench,
  lightbulb: Lightbulb,
  briefcase: BriefcaseBusiness,
  laptop: Laptop,
  'book-open': BookOpen,
  'file-text': FileText,
  mail: Mail,
  phone: Phone,
  'heart-pulse': HeartPulse,
  dumbbell: Dumbbell,
  music: Music,
  gamepad: Gamepad2,
  plane: Plane,
  car: Car,
  bike: Bike,
  baby: Baby,
  'paw-print': PawPrint,
  gift: Gift,
  users: Users,
  tag: Tag,
};

export const CATEGORY_ICON_CHOICES = Object.entries(ICONS).map(([key, Icon]) => ({
  key,
  Icon,
  label: `tasks.icon.${key}` as TextKey,
}));

export function categoryIcon(name: string | null | undefined): LucideIcon {
  return own(ICONS, name) ?? Tag;
}

/** Symbol auf getönter Fläche (Verwaltung, Putzplan) */
export function CategoryBadge({ category }: { category: Pick<CategoryRow, 'icon' | 'color'> }) {
  const Icon = categoryIcon(category.icon);
  const colors = colorClasses(category.color);
  return (
    <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', colors.soft, colors.text)}>
      <Icon aria-hidden className="size-5" />
    </span>
  );
}

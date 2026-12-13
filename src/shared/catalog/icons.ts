import {
  Apple,
  Candy,
  Coffee,
  Croissant,
  CupSoda,
  Drumstick,
  Milk,
  Package,
  Snowflake,
  Sparkles,
  SprayCan,
  Tag,
  Wheat,
  type LucideIcon,
} from 'lucide-react';

/** Symbole der Kategorien (Spalte `icon`). Unbekannte Namen bekommen ein neutrales Etikett. */
const ICONS: Record<string, LucideIcon> = {
  apple: Apple,
  croissant: Croissant,
  milk: Milk,
  drumstick: Drumstick,
  snowflake: Snowflake,
  wheat: Wheat,
  coffee: Coffee,
  candy: Candy,
  'cup-soda': CupSoda,
  'spray-can': SprayCan,
  sparkles: Sparkles,
  package: Package,
};

export function categoryIcon(name: string | null | undefined): LucideIcon {
  return (name && ICONS[name]) || Tag;
}

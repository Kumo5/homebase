import { own } from '@/shared/lib/own';

/**
 * Farben der Notizen (0026): sechs feste oder eine eigene. Gespeichert wird der Name oder der gewählte Wert als #rrggbb. Gezeigt
 * wird nie die reine Farbe hinter dem Text, sondern ein zarter Ton: ein kleiner Teil Farbe, der Rest Kartenfläche. So bleibt der
 * Text bei JEDER Farbe lesbar, hell und dunkel (extras.test.ts rechnet das nach).
 *
 * Feste Werte statt Design-Tokens, weil eigene Farben auch nur Werte sind und beide denselben Weg gehen (docs/DESIGN.md).
 */
export const NOTE_COLORS = { rot: '#c8463c', orange: '#dd7a26', gelb: '#e3b92c', gruen: '#4f9156', blau: '#3f7dbd', lila: '#8d62a8' } as const;
export type NoteColorName = keyof typeof NOTE_COLORS;

const isOwnColor = (color: string) => /^#[0-9a-f]{6}$/.test(color);

/** Dieselbe Regel wie in der Datenbank */
export const isNoteColor = (color: unknown): color is string => typeof color === 'string' && (Object.hasOwn(NOTE_COLORS, color) || isOwnColor(color));

/** Kartenflächen aus tokens.css (der Test vergleicht) */
export const CARD = { light: '#ffffff', dark: '#232724' } as const;
const FILL = { light: 0.17, dark: 0.2 } as const;
const EDGE = 0.36;

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
const mixColors = (color: string, ground: string, part: number): string => {
  const below = channels(ground);
  return `#${channels(color).map((c, i) => Math.round(c * part + below[i]! * (1 - part)).toString(16).padStart(2, '0')).join('')}`;
};

/** Der volle Ton für Punkt und Farbknopf; null = keine (oder eine unbekannte) Farbe */
export function rawColor(color: string | null | undefined): string | null {
  return own<string>(NOTE_COLORS, color) ?? (color && isOwnColor(color) ? color : null);
}

/**
 * Für eine gefärbte Fläche: Klasse `note-tint` (globals.css) und die Töne für beide Designs. Ohne Farbe leer.
 */
export function noteTint(color: string | null | undefined): { className?: string; style?: Record<string, string> } {
  const raw = rawColor(color);
  if (!raw) return {};
  return {
    className: 'note-tint',
    style: {
      '--tint-light': mixColors(raw, CARD.light, FILL.light),
      '--tint-dark': mixColors(raw, CARD.dark, FILL.dark),
      '--edge-light': mixColors(raw, CARD.light, EDGE),
      '--edge-dark': mixColors(raw, CARD.dark, EDGE),
    },
  };
}

const RECENT_KEY = 'homebase.notes.colors';
export const RECENT_MAX = 6;

/** Zuletzt benutzte eigene Farben, je Gerät */
export function recentColors(storage: Pick<Storage, 'getItem'> = localStorage): string[] {
  try {
    const stored: unknown = JSON.parse(storage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((c): c is string => typeof c === 'string' && isOwnColor(c)).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function rememberColor(color: string, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): string[] {
  const next = [color, ...recentColors(storage).filter((c) => c !== color)].slice(0, RECENT_MAX);
  try {
    storage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Speicher gesperrt: Die Farbe gilt trotzdem, sie steht nur nicht zum Wiederverwenden bereit
  }
  return next;
}

import { cleanName, ITEM_NAME_MAX } from './names';
import { unitFromText, type Unit } from './units';

export type QuickInput = {
  name: string;
  quantity: number | null;
  unit: Unit | null;
  /** „!“ am Anfang („!Milch“, „! 2 l Milch“): als dringend markieren (Phase 3c) */
  urgent?: boolean;
};

/** „!“ (auch mehrere) am Anfang der Eingabe */
const URGENT = /^!+\s*/;

const NUMBER = String.raw`(\d+(?:[.,]\d+)?)`;
/** „2 kg Äpfel“, „2kg Äpfel“, „2x Milch“, „1,5 l Milch“ */
const LEADING = new RegExp(String.raw`^${NUMBER}\s*([\p{L}.]+)?\s+(.+)$`, 'u');
/** „Äpfel 2 kg“, „Milch 2“ */
const TRAILING = new RegExp(String.raw`^(.+?)\s+${NUMBER}\s*([\p{L}.]+)?$`, 'u');

function toNumber(text: string): number | null {
  const n = Number(text.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 100000 ? n : null;
}

/**
 * Schnelleingabe: erkennt Menge und Einheit am Anfang oder Ende („2 kg Äpfel“, „Äpfel 2 kg“).
 * Ein Wort nach der Zahl, das keine bekannte Einheit ist, gehört zum Namen („3 Zitronen“ → 3, „Zitronen“).
 * Ein „!“ am Anfang markiert den Eintrag als dringend („!Milch“).
 */
export function parseQuickInput(text: string): QuickInput {
  const cleaned = cleanName(text);
  const urgent = URGENT.test(cleaned);
  const parsed = parseAmount(urgent ? cleaned.replace(URGENT, '') : cleaned);
  return urgent ? { ...parsed, urgent: true } : parsed;
}

function parseAmount(input: string): QuickInput {
  const plain: QuickInput = { name: input.slice(0, ITEM_NAME_MAX), quantity: null, unit: null };

  const lead = LEADING.exec(input);
  if (lead) {
    const quantity = toNumber(lead[1]!);
    const unit = lead[2] ? unitFromText(lead[2]) : null;
    const name = lead[2] && !unit ? `${lead[2]} ${lead[3]}` : lead[3]!;
    if (quantity !== null) return { name: cleanName(name).slice(0, ITEM_NAME_MAX), quantity, unit: unit === 'Stück' ? null : unit };
  }

  const trail = TRAILING.exec(input);
  if (trail) {
    const quantity = toNumber(trail[2]!);
    const unit = trail[3] ? unitFromText(trail[3]) : null;
    // „Milch 3,5 %“ oder „Cola 0,5 Liter“ ok – aber ein unbekanntes Wort hinter der Zahl bleibt Teil des Namens
    if (quantity !== null && (!trail[3] || unit)) {
      return { name: cleanName(trail[1]!).slice(0, ITEM_NAME_MAX), quantity, unit: unit === 'Stück' ? null : unit };
    }
  }
  return plain;
}

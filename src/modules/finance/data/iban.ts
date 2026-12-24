/**
 * Kontonummern gehören nicht in die App (Entscheidung E, 2026-12-24). Gesucht wird eine IBAN irgendwo im Text, auch mit
 * Leerzeichen. Deutsche werden an der Form erkannt (auch mit Tippfehler), andere an Länge und Prüfziffer.
 */
const LENGTHS: Record<string, number> = {
  DE: 22, AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GR: 27, HR: 21,
  HU: 28, IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24,
  SE: 24, SI: 19, SK: 24, SM: 27, TR: 26, AL: 28, BA: 20, MD: 24, ME: 22, MK: 19, RS: 22, UA: 29, XK: 20, FO: 18, GL: 18,
};

function checksumFits(iban: string): boolean {
  let rest = 0;
  for (const char of iban.slice(4) + iban.slice(0, 4)) {
    const value = parseInt(char, 36);
    rest = (rest * (value > 9 ? 100 : 10) + value) % 97;
  }
  return rest === 1;
}

const isIban = (compact: string): boolean => {
  const length = LENGTHS[compact.slice(0, 2)];
  if (!length || length > compact.length || !/^\d\d$/.test(compact.slice(2, 4))) return false;
  const iban = compact.slice(0, length);
  return iban.replace(/\D/g, '').length >= 9 && checksumFits(iban);
};

export function containsIban(text: string | null | undefined): boolean {
  if (!text) return false;
  const upper = text.toUpperCase();
  // Das Länderkürzel steht am Wortanfang, sonst wäre „Gemeinde 0123 …“ eine deutsche IBAN
  for (const match of upper.matchAll(/(?<!\p{L})(?:IBAN)?([A-Z]{2})(?=[^A-Z0-9]*\d)/gu)) {
    const compact = upper.slice(match.index + match[0].length - 2).replace(/[^A-Z0-9]/g, '');
    if (/^DE\d{20}/.test(compact)) return true;
    if (isIban(compact)) return true;
  }
  // Direkt an ein Wort geklebt („KontoDE89…“): nur mit passender Prüfziffer
  for (const match of upper.matchAll(/(?=[A-Z]{2}\d)/g)) {
    if (isIban(upper.slice(match.index).replace(/[^A-Z0-9]/g, ''))) return true;
  }
  return false;
}

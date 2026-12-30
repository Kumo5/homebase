/**
 * Links in Notizen. Erlaubt sind nur Webseiten (http, https): So kann hinter einem Link nie etwas stecken, das in der App
 * selbst etwas auslöst (`javascript:` …).
 */

/** Eingetippte Adresse vervollständigen und prüfen; null = keine Webseite */
export function cleanAddress(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  // „beispiel.de:8080“ hat ein Doppelpunkt, aber kein Protokoll
  const address = /^https?:\/\//i.test(text) ? text : /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text) ? null : `https://${text}`;
  if (!address) return null;
  try {
    const url = new URL(address);
    // Name und Passwort in der Adresse täuschen eine andere Seite vor (https://bank.de@böse.example)
    if (!/^https?:$/.test(url.protocol) || !/[^.]\.[^.]/.test(url.hostname) || url.username || url.password) return null;
    // Klammern und senkrechte Striche hätten im Markdown eine eigene Bedeutung
    return url.href.replace(/[()|<>\\]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  } catch {
    return null;
  }
}

/** Adressen im gewöhnlichen Text, wie sie auch die Leseansicht verlinkt */
const ADDRESS = /(?:https?:\/\/|www\.)[^\s<>[\]*`]+/gi;

/** Satzzeichen am Ende gehören zum Satz, eine schließende Klammer nur, wenn ihr die öffnende in der Adresse fehlt: …/Bank_(Möbel) */
function withoutPunctuation(word: string): string {
  let extra = word.split(')').length - word.split('(').length;
  let end = word.length;
  while (end > 0 && (/[.,;:!?'"„“”]/.test(word[end - 1]!) || (word[end - 1] === ')' && extra-- > 0))) end--;
  return word.slice(0, end);
}

export function addressesIn(text: string): { from: number; to: number; href: string }[] {
  return [...text.matchAll(ADDRESS)].flatMap((m) => {
    const word = withoutPunctuation(m[0]);
    const href = cleanAddress(word);
    return href ? [{ from: m.index, to: m.index + word.length, href }] : [];
  });
}

/** Name der Webseite ohne „www.“ */
export function siteName(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./, '');
  } catch {
    return href;
  }
}

export const isYouTube = (href: string): boolean => /^(?:(?:m|music)\.)?youtube\.com$|^youtu\.be$/.test(siteName(href));

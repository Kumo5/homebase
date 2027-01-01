import { cleanName } from '@/shared/catalog/names';
import { TAG_MAX, TAGS_MAX, URL_MAX } from './tables';

/** Link aufräumen: „beispiel.de/kuchen“ bekommt „https://“. Kein brauchbarer Link → null. Name und Passwort darin sind wie in Notizen nicht erlaubt */
export function cleanUrl(value: string): string | null {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  const full = /^https?:\/\//i.test(text) ? text : /^[a-z][a-z0-9+.-]*:/i.test(text) ? '' : `https://${text}`;
  try {
    const url = new URL(full);
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') && !url.username && !url.password && full.length <= URL_MAX ? full : null;
  } catch {
    return null;
  }
}

/** Eine Zeile = ein Schritt */
export const stepsOf = (instructions: string): string[] => instructions.split('\n').map((s) => s.trim()).filter(Boolean);

export function cleanTags(tags: readonly string[]): string[] {
  const result: string[] = [];
  for (const raw of tags) {
    const tag = [...cleanName(raw.replace(/^#+/, '').replace(/,/g, ' '))].slice(0, TAG_MAX).join('').trim();
    if (tag && !result.some((t) => t.toLowerCase() === tag.toLowerCase())) result.push(tag);
  }
  return result.slice(0, TAGS_MAX);
}

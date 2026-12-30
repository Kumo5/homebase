import { t } from '@/shared/i18n';

/**
 * Fotos im Text einer Notiz: jedes steht als `![Foto](datei:<pfad>)` allein auf einer Zeile. Andere Bilder (`https:` …) sind
 * keine Fotos der App und werden nie geladen. Pfade wie in Migration 0019:
 *   <haushalt>/notizen/<uuid>.<endung>           Fotos gemeinsamer Notizen
 *   <haushalt>/privat/<person>/<uuid>.<endung>   Fotos privater Notizen
 * Zeichnungen und Aufnahmen (0026, Endung m4a oder webm) gehen denselben Weg, nur mit anderer Beschreibung:
 * `![Zeichnung, 100 Prozent](datei:…)`, `![Aufnahme, 83 Sekunden](datei:…)`.
 */
export const PHOTOS_MAX = 20;
/** Größer als die Artikelfotos: Schrift auf dem Foto soll lesbar bleiben */
export const PHOTO_MAX_SIDE = 1600;

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PATH = `${ID}/(?:notizen|privat/${ID})/${ID}\\.(?:webp|jpg|png|m4a|webm)`;
const LINK = new RegExp(`\\]\\(datei:(${PATH})\\)`, 'g');
const ADDRESS = new RegExp(`^datei:(${PATH})$`);
const LINE = new RegExp(`^[ \\t]*!\\[[^\\]\\n]*\\]\\(datei:${PATH}\\)[ \\t]*$`);

export const isPhotoPath = (path: unknown): path is string => typeof path === 'string' && ADDRESS.test(`datei:${path}`);

/** Pfad aus der Adresse eines Bildes; null = kein Foto der App */
export const photoFromAddress = (address: unknown): string | null => (typeof address === 'string' && ADDRESS.exec(address)?.[1]) || null;

export const isAudioPath = (path: string) => /\.(?:m4a|webm)$/.test(path);

/** Wofür das Foto steht. Mehr als Buchstaben, Ziffern und einfache Satzzeichen gibt es darin nicht. */
export const isPlainAlt = (alt: string) => /^[\p{L}\p{N} .,-]*$/u.test(alt);

/**
 * Aussehen: Breite in Prozent des Textes und, bei kleinen und mittleren Fotos, die Seite, an der es steht; der Text läuft
 * daneben weiter. Steht als Zusatz in der Beschreibung (`![Foto, links, 25 Prozent](datei:…)`). Die Breite bleibt am Ende,
 * so verstehen ältere Fassungen der App sie weiter und behalten den Rest. Ohne Zusatz = automatische Größe; so stehen
 * Fotos in Notizen von früher, neu gewählte
 * bekommen immer eine der drei Größen (eine Kopie sieht aus wie ihr Original).
 */
export type PhotoSide = 'links' | 'rechts';
export type PhotoLook = { width: number | null; side: PhotoSide | null };
export const PHOTO_SIZES = { small: 25, medium: 50, full: 100 } as const;
/** Rest, den ältere Fassungen beim Zurückstellen auf „Automatisch“ stehen lassen */
const LEFTOVER = /(?:, (?:links|rechts))+$/;
const LOOK = /(?:, (links|rechts))?, (\d{2,3}) Prozent$/;

/** Beschreibung ohne den Zusatz und das Aussehen; width null = automatisch */
export function photoLook(alt: string): PhotoLook & { label: string } {
  const found = LOOK.exec(alt);
  const width = Number(found?.[2]);
  if (!found || width < 20 || width > 100) return { label: alt.replace(LEFTOVER, ''), width: null, side: null };
  // Neben breiteren Fotos (ältere Fassungen ändern nur die Breite) ist kein Platz für Text
  return { label: alt.slice(0, found.index).replace(LEFTOVER, ''), width, side: width <= PHOTO_SIZES.medium ? ((found[1] as PhotoSide | undefined) ?? null) : null };
}

export const withPhotoLook = (alt: string, { width, side }: PhotoLook): string =>
  `${photoLook(alt).label}${width === null ? '' : `${side ? `, ${side}` : ''}, ${width} Prozent`}`;

/** So kommen neue Fotos in die Notiz: wie nach einem Tipp auf „Mittel“ */
export const newPhotoAlt = (label: string): string => withPhotoLook(label, { width: PHOTO_SIZES.medium, side: 'links' });

/** Selbst gezeichnet: Weiterzeichnen ersetzt das Bild. Auf einem gewöhnlichen Foto entsteht dagegen ein zweites. */
export const isDrawing = (alt: string): boolean => [t('notes.drawing'), t('notes.painted')].includes(photoLook(alt).label);

/** Die Dauer steht im Text: So ist sie bekannt, ohne die Aufnahme zu laden */
export const audioAlt = (seconds: number): string => `${t('notes.audio')}, ${Math.max(1, Math.round(seconds))} Sekunden`;
export const audioSeconds = (alt: string): number => Number(/, (\d{1,4}) Sekunden$/.exec(alt)?.[1] ?? 0);

/** Kleine Fotos haben überall Text neben sich, mittlere nur, wo genug Platz ist */
export const isSmallPhoto = (width: number) => width < 40;

/** Steht in diesem Text ein Foto, neben dem der Text weiterläuft? */
export const hasSidePhoto = (body: string) => /, (?:links|rechts), (?:[2-4]\d|50) Prozent\]\(datei:/.test(body);

export const photoLine = (path: string, alt: string) => `![${alt}](datei:${path})`;
export const isPhotoLine = (line: string) => LINE.test(line);

/** Beschreibung beim Kopieren innerhalb der App: nur, was die App selbst vergibt */
export function cleanAlt(path: string, alt: string): string {
  if (isAudioPath(path)) return audioAlt(audioSeconds(alt));
  return withPhotoLook(isDrawing(alt) ? photoLook(alt).label : t('notes.photo'), photoLook(alt));
}

/** Wie eine Notiz heißt, die nur aus einem Foto, einer Zeichnung oder einer Aufnahme besteht; null = nichts davon */
export function pictureTitle(body: string): string | null {
  const [, alt = '', path] = new RegExp(`!\\[([^\\]\\n]*)\\]\\(datei:(${PATH})\\)`).exec(body) ?? [];
  if (!path) return null;
  return isAudioPath(path) ? t('notes.audio') : isDrawing(alt) ? photoLook(alt).label : t('notes.photo');
}

/** Alle Fotos im Text, jedes einmal */
export const photoPaths = (body: string): string[] => [...new Set([...body.matchAll(LINK)].map((m) => m[1]!))];

export const replacePhotos = (body: string, next: (path: string) => string): string => body.replace(LINK, (_, path: string) => `](datei:${next(path)})`);

/** Dasselbe Foto heißt in jedem Ordner gleich */
const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** Text, in dem es egal ist, in welchem Ordner ein Foto liegt */
export const ignoringFolders = (body: string): string => replacePhotos(body, fileName);

export const withoutPhotos = (body: string): string => (body.includes('](datei:') ? body.split('\n').filter((line) => !isPhotoLine(line)).join('\n') : body);

/** Wohin ein Foto gehört, je nachdem, wer die Notiz sieht */
export function photoHome(path: string, to: { householdId: string; userId: string; visibility: 'private' | 'household' }): string {
  return `${to.householdId}/${to.visibility === 'private' ? `privat/${to.userId}` : 'notizen'}/${fileName(path)}`;
}

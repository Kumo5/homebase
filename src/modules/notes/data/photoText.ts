/**
 * Fotos im Text einer Notiz: jedes steht als `![Foto](datei:<pfad>)` allein auf einer Zeile. Andere Bilder (`https:` …) sind
 * keine Fotos der App und werden nie geladen. Pfade wie in Migration 0019:
 *   <haushalt>/notizen/<uuid>.<endung>           Fotos gemeinsamer Notizen
 *   <haushalt>/privat/<person>/<uuid>.<endung>   Fotos privater Notizen
 */
export const PHOTOS_MAX = 20;
/** Größer als die Artikelfotos: Schrift auf dem Foto soll lesbar bleiben */
export const PHOTO_MAX_SIDE = 1600;

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PATH = `${ID}/(?:notizen|privat/${ID})/${ID}\\.(?:webp|jpg|png)`;
const LINK = new RegExp(`\\]\\(datei:(${PATH})\\)`, 'g');
const ADDRESS = new RegExp(`^datei:(${PATH})$`);
const LINE = new RegExp(`^[ \\t]*!\\[[^\\]\\n]*\\]\\(datei:${PATH}\\)[ \\t]*$`);

export const isPhotoPath = (path: unknown): path is string => typeof path === 'string' && ADDRESS.test(`datei:${path}`);

/** Pfad aus der Adresse eines Bildes; null = kein Foto der App */
export const photoFromAddress = (address: unknown): string | null => (typeof address === 'string' && ADDRESS.exec(address)?.[1]) || null;

/** Wofür das Foto steht. Mehr als Buchstaben, Ziffern und einfache Satzzeichen gibt es darin nicht. */
export const isPlainAlt = (alt: string) => /^[\p{L}\p{N} .,-]*$/u.test(alt);
export const photoLine = (path: string, alt: string) => `![${alt}](datei:${path})`;
export const isPhotoLine = (line: string) => LINE.test(line);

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

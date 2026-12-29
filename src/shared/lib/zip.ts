/**
 * Kleiner ZIP-Schreiber und -Leser für die Sicherung mit Fotos. Geschrieben wird ohne Komprimieren (Fotos sind es schon);
 * gelesen wird auch, was Windows, macOS oder iOS neu gepackt haben. Kein ZIP64, keine Verschlüsselung.
 */

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END_SIZE = 22;
/** Namen stehen in UTF-8 */
const UTF8 = 0x0800;
const ENCRYPTED = 0x0001;
const STORED = 0;
const DEFLATED = 8;

const CRC = new Uint32Array(256).map((_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export type ZipInput = { name: string; data: Uint8Array<ArrayBuffer> };

/** 2 und 4 Byte lange Zahlen, kleinstes Byte zuerst */
function header(size: number, fields: readonly (readonly [offset: number, bytes: 2 | 4, value: number])[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(size);
  const view = new DataView(result.buffer);
  for (const [offset, bytes, value] of fields) {
    if (bytes === 2) view.setUint16(offset, value, true);
    else view.setUint32(offset, value, true);
  }
  return result;
}

export function writeZip(files: readonly ZipInput[], now = new Date()): Blob {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const body: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let directorySize = 0;
  for (const { name, data } of files) {
    const nameBytes = new TextEncoder().encode(name);
    /** Diese Felder stehen in beiden Köpfen in derselben Reihenfolge, nur versetzt */
    const common = (start: number) =>
      [
        [start, 2, 20],
        [start + 2, 2, UTF8],
        [start + 4, 2, STORED],
        [start + 6, 2, time],
        [start + 8, 2, date],
        [start + 10, 4, crc32(data)],
        [start + 14, 4, data.length],
        [start + 18, 4, data.length],
        [start + 22, 2, nameBytes.length],
      ] as const;
    body.push(header(30, [[0, 4, LOCAL], ...common(4)]), nameBytes, data);
    directory.push(header(46, [[0, 4, CENTRAL], [4, 2, 20], ...common(6), [42, 4, offset]]), nameBytes);
    offset += 30 + nameBytes.length + data.length;
    directorySize += 46 + nameBytes.length;
  }
  const end = header(END_SIZE, [[0, 4, END], [8, 2, files.length], [10, 2, files.length], [12, 4, directorySize], [16, 4, offset]]);
  return new Blob([...body, ...directory, end], { type: 'application/zip' });
}

export type ZipEntry = {
  name: string;
  /** Größe entpackt, laut Verzeichnis */
  size: number;
  /** Entpackt höchstens `max` Byte und prüft die Prüfsumme; wirft, wenn etwas nicht stimmt */
  read(max: number): Promise<Uint8Array<ArrayBuffer>>;
};

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const viewOf = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, data.byteLength);

/** Inhaltsverzeichnis lesen; die Dateien selbst erst mit `read`. Wirft, wenn es keine lesbare ZIP-Datei ist. */
export async function openZip(file: Blob): Promise<ZipEntry[]> {
  // Das Ende steht ganz hinten, dahinter höchstens ein Kommentar (65.535 Byte)
  const tail = await bytesOf(file.slice(Math.max(0, file.size - END_SIZE - 0xffff)));
  const tailView = viewOf(tail);
  let end = tail.length - END_SIZE;
  while (end >= 0 && tailView.getUint32(end, true) !== END) end--;
  if (end < 0) throw new Error('zip: kein Verzeichnis');
  const count = tailView.getUint16(end + 10, true);
  const size = tailView.getUint32(end + 12, true);
  const start = tailView.getUint32(end + 16, true);
  if (start + size > file.size) throw new Error('zip: abgeschnitten');

  const directory = await bytesOf(file.slice(start, start + size));
  const view = viewOf(directory);
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > directory.length || view.getUint32(at, true) !== CENTRAL) throw new Error('zip: Verzeichnis beschädigt');
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const packed = view.getUint32(at + 20, true);
    const unpacked = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const offset = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(directory.subarray(at + 46, at + 46 + nameLength)).replace(/\\/g, '/');
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (name.endsWith('/')) continue;
    entries.push({
      name,
      size: unpacked,
      async read(max) {
        if (unpacked > max) throw new Error('zip: zu groß');
        if (flags & ENCRYPTED || (method !== STORED && method !== DEFLATED)) throw new Error('zip: Verfahren unbekannt');
        const head = viewOf(await bytesOf(file.slice(offset, offset + 30)));
        if (head.byteLength < 30 || head.getUint32(0, true) !== LOCAL) throw new Error('zip: Datei beschädigt');
        const from = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const raw = file.slice(from, from + packed);
        const data = method === STORED ? await bytesOf(raw) : await inflate(raw, unpacked);
        if (data.length !== unpacked || crc32(data) !== crc) throw new Error('zip: Prüfsumme falsch');
        return data;
      },
    });
  }
  return entries;
}

/** Hört auf, sobald mehr herauskommt als angekündigt: Eine winzige Datei kann sich sonst auf Gigabytes entpacken */
async function inflate(raw: Blob, size: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = raw.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const result = new Uint8Array(size);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return result.subarray(0, length);
    if (length + value.length > size) {
      await reader.cancel();
      throw new Error('zip: größer als angegeben');
    }
    result.set(value, length);
    length += value.length;
  }
}

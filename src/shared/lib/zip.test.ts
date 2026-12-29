import { describe, expect, it } from 'vitest';
import { crc32, openZip, writeZip } from './zip';

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data: Uint8Array) => new TextDecoder().decode(data);

/** Wie Windows oder macOS: komprimiert */
async function packed(name: string, content: Uint8Array<ArrayBuffer>, { size = content.length, crc = crc32(content) } = {}): Promise<Blob> {
  const data = new Uint8Array(await new Response(new Blob([content]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  const [local, central, end] = [new DataView(new ArrayBuffer(30)), new DataView(new ArrayBuffer(46)), new DataView(new ArrayBuffer(22))];
  const n = bytes(name);
  local.setUint32(0, 0x04034b50, true);
  local.setUint16(26, n.length, true);
  central.setUint32(0, 0x02014b50, true);
  central.setUint16(10, 8, true);
  central.setUint32(16, crc, true);
  central.setUint32(20, data.length, true);
  central.setUint32(24, size, true);
  central.setUint16(28, n.length, true);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, 1, true);
  end.setUint32(12, 46 + n.length, true);
  end.setUint32(16, 30 + n.length + data.length, true);
  return new Blob([local.buffer, n, data, central.buffer, n, end.buffer]);
}

describe('ZIP', () => {
  it('Prüfsumme wie im Standard', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926);
  });

  it('hin und zurück, auch leer und mit Umlauten im Namen', async () => {
    const files = [
      { name: 'daten.json', data: bytes('{"ä":1}') },
      { name: 'fotos/größe/a.webp', data: new Uint8Array([0, 255, 80, 75, 5, 6]) },
      { name: 'leer', data: new Uint8Array() },
    ];
    const entries = await openZip(writeZip(files));
    expect(entries.map((e) => [e.name, e.size])).toEqual(files.map((f) => [f.name, f.data.length]));
    for (const [i, entry] of entries.entries()) expect(await entry.read(100)).toEqual(files[i]!.data);
  });

  it('liest neu gepackte Dateien', async () => {
    const [entry] = await openZip(await packed('ordner\\daten.json', bytes('a'.repeat(5000))));
    expect(entry!.name).toBe('ordner/daten.json');
    expect(text(await entry!.read(5000))).toBe('a'.repeat(5000));
  });

  it('hält kaputte, zu große und falsch angekündigte Dateien auf', async () => {
    await expect(openZip(new Blob(['kein zip']))).rejects.toThrow('zip');
    const good = writeZip([{ name: 'a', data: bytes('Hallo Welt') }]);
    await expect(openZip(good.slice(0, good.size - 30))).rejects.toThrow('zip');
    await expect(openZip(good.slice(5))).rejects.toThrow('zip');
    const [big] = await openZip(good);
    await expect(big!.read(9)).rejects.toThrow('zu groß');

    const broken = new Uint8Array(await good.arrayBuffer());
    broken[33]! ^= 1;
    await expect((await openZip(new Blob([broken])))[0]!.read(100)).rejects.toThrow('Prüfsumme');
    const [bomb] = await openZip(await packed('a', new Uint8Array(1_000_000), { size: 10 }));
    await expect(bomb!.read(100)).rejects.toThrow('größer');
  });
});

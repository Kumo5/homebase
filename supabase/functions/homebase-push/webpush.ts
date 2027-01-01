// Meldung verschlüsseln und verschicken (Web Push: RFC 8291, RFC 8188, RFC 8292), nur mit eingebauter Verschlüsselung (WebCrypto).
// Der Zustelldienst (Google, Apple, Mozilla, Microsoft) sieht nur verschlüsselten Inhalt; lesen kann ihn allein das Gerät.
// Ohne Deno-Eigenheiten, damit die Tests der App es prüfen können (src/app/push/webpush.test.ts).

type Bytes = Uint8Array<ArrayBuffer>;
const text = new TextEncoder();
const P256 = { name: 'ECDH', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', namedCurve: 'P-256' };

export const toBase64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromBase64Url = (value: string): Bytes => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

function join(...parts: Uint8Array[]): Bytes {
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

async function hkdf(salt: Bytes, secret: Bytes, info: Uint8Array, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: info as Bytes }, key, length * 8));
}

/** Das Schlüsselpaar des Servers, wie es im Tresor liegt */
export async function createServerKeys(): Promise<string> {
  const pair = await crypto.subtle.generateKey(SIGN, true, ['sign', 'verify']);
  const { crv, kty, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return JSON.stringify({ kty, crv, x, y, d });
}

/** Öffentlicher Teil: Ihn braucht die App zum Einschalten, er ist nicht geheim */
export function publicKey(keys: string): string {
  const { x, y } = JSON.parse(keys) as { x: string; y: string };
  return toBase64Url(join(new Uint8Array([4]), fromBase64Url(x), fromBase64Url(y)));
}

export type Device = { endpoint: string; p256dh: string; auth: string };

/** `fixed` nur für den Test mit dem Beispiel aus RFC 8291 */
export async function encrypt(payload: string, device: Pick<Device, 'p256dh' | 'auth'>, fixed?: { salt: Bytes; pair: CryptoKeyPair }): Promise<Bytes> {
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  // Für jede Meldung ein neues Schlüsselpaar
  const pair = fixed?.pair ?? ((await crypto.subtle.generateKey(P256, true, ['deriveBits'])) as CryptoKeyPair);
  const receiver = fromBase64Url(device.p256dh);
  const sender = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', receiver, P256, false, []) }, pair.privateKey, 256),
  );
  const secret = await hkdf(fromBase64Url(device.auth), shared, join(text.encode('WebPush: info\0'), receiver, sender), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, text.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, secret, text.encode('Content-Encoding: nonce\0'), 12);
  // Ein einziger Abschnitt, 2 = Ende der Nachricht
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(text.encode(payload), new Uint8Array([2])));
  return join(salt, new Uint8Array([0, 0, 16, 0, sender.length]), sender, new Uint8Array(sealed));
}

/** Ausweis gegenüber dem Zustelldienst: nur für dessen Adresse, 12 Stunden gültig */
export async function authorization(endpoint: string, keys: string, contact: string, now = Date.now()): Promise<string> {
  const part = (value: unknown) => toBase64Url(text.encode(JSON.stringify(value)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact })}`;
  const key = await crypto.subtle.importKey('jwk', JSON.parse(keys) as JsonWebKey, SIGN, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text.encode(unsigned));
  return `vapid t=${unsigned}.${toBase64Url(new Uint8Array(signature))}, k=${publicKey(keys)}`;
}

/** sent = angenommen · gone = Gerät gibt es nicht mehr · later = Zustelldienst gestört · refused = abgelehnt, ein neuer Versuch hilft nicht */
export type Result = { state: 'sent' | 'gone' | 'later' | 'refused'; status: number };

export async function send(device: Device, payload: string, keys: string, contact: string, call: typeof fetch = fetch, ttl = 6 * 3600): Promise<Result> {
  try {
    const response = await call(device.endpoint, {
      method: 'POST',
      // Nie weiterleiten lassen: Nur die in der Datenbank erlaubten Zustelldienste werden aufgerufen
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: await authorization(device.endpoint, keys, contact),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(ttl),
        Urgency: 'high',
      },
      body: await encrypt(payload, device),
    });
    await response.body?.cancel();
    const { status } = response;
    if (status >= 200 && status < 300) return { state: 'sent', status };
    if (status === 404 || status === 410) return { state: 'gone', status };
    return { state: status === 429 || status >= 500 ? 'later' : 'refused', status };
  } catch {
    return { state: 'later', status: 0 };
  }
}

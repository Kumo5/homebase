import { describe, expect, it } from 'vitest';
import { authorization, createServerKeys, encrypt, fromBase64Url, publicKey, send, toBase64Url } from '../../../supabase/functions/homebase-push/webpush.ts';

const P256 = { name: 'ECDH', namedCurve: 'P-256' };
/** Beispiel aus RFC 8291, Anhang A */
const device = {
  endpoint: 'https://push.example.net/push/JzLQ3raZJfFBR0aqvOMsLrt54w4rJUsV',
  p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
};

describe('Push verschlüsseln und verschicken', () => {
  it('trifft das Beispiel aus RFC 8291 Zeichen für Zeichen', async () => {
    const raw = fromBase64Url('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
    const jwk = { kty: 'EC', crv: 'P-256', x: toBase64Url(raw.slice(1, 33)), y: toBase64Url(raw.slice(33)) };
    const pair = {
      publicKey: await crypto.subtle.importKey('jwk', jwk, P256, true, []),
      privateKey: await crypto.subtle.importKey('jwk', { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, P256, true, ['deriveBits']),
    };
    const sealed = await encrypt('When I grow up, I want to be a watermelon', device, { salt: fromBase64Url('DGv6ra1nlYgDCS1FRnbzlw'), pair });
    expect(toBase64Url(sealed)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('weist sich gegenüber dem Zustelldienst mit einer gültigen Unterschrift aus', async () => {
    const keys = await createServerKeys();
    expect(keys.length).toBeGreaterThan(100);
    const header = await authorization(device.endpoint, keys, 'https://app.example/', 0);
    const [, head, claims, signature, k] = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header)!;
    expect(k).toBe(publicKey(keys));
    expect(header).not.toContain((JSON.parse(keys) as { d: string }).d);
    expect(JSON.parse(atob(claims!))).toEqual({ aud: 'https://push.example.net', exp: 43200, sub: 'https://app.example/' });
    const key = await crypto.subtle.importKey('raw', fromBase64Url(k!), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromBase64Url(signature!), new TextEncoder().encode(`${head}.${claims}`))).toBe(true);
  });

  it('unterscheidet angekommen, abgemeldet, gestört und abgelehnt', async () => {
    const keys = await createServerKeys();
    const state = async (status: number) => (await send(device, '{}', keys, 'https://app.example/', async () => new Response(null, { status }))).state;
    expect([await state(201), await state(404), await state(410), await state(429), await state(503), await state(403), await state(302)]).toEqual(
      ['sent', 'gone', 'gone', 'later', 'later', 'refused', 'refused'],
    );
    expect((await send(device, '{}', keys, 'https://app.example/', () => Promise.reject(new Error('offline')))).state).toBe('later');
  });
});

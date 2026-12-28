import { describe, expect, it } from 'vitest';
import { deviceOf } from './device';

const of = (userAgent: string, maxTouchPoints = 0, coarse = maxTouchPoints > 0, shortSide = 744) => deviceOf({ userAgent, maxTouchPoints, coarse, shortSide });
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

describe('Gerät erkennen', () => {
  it('Handys', () => {
    expect(of('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', 5)).toBe('phone');
    expect(of('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36', 5)).toBe('phone');
    expect(of('Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36', 5)).toBe('phone');
    expect(of('Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0', 5)).toBe('phone');
  });
  it('iPad, auch als Mac getarnt und mit Tastatur oder Maus', () => {
    expect(of('Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', 5)).toBe('pad');
    expect(of(MAC, 5)).toBe('pad');
    expect(of(MAC, 5, false)).toBe('pad');
  });
  it('Android-Tablets, auch mit der Computer-Fassung', () => {
    expect(of('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', 5)).toBe('pad');
    expect(of('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', 5)).toBe('pad');
  });
  it('Handys mit „Desktop-Website“ bleiben Handys', () => {
    expect(of(MAC, 5, true, 390)).toBe('phone');
    expect(of('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', 5, true, 412)).toBe('phone');
  });
  it('alles andere ist ein PC, auch mit Touchscreen', () => {
    expect(of(MAC)).toBe('pc');
    expect(of('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36', 10)).toBe('pc');
    expect(of('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36', 10, false)).toBe('pc');
    expect(of('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 10, false)).toBe('pc');
    expect(of('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36', 10)).toBe('pc');
  });
});

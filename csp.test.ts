import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy } from './csp.ts';

const sha = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const part = (policy: string, name: string) => policy.split('; ').find((p) => p.startsWith(`${name} `));

describe('Content-Security-Policy', () => {
  const html = '<head><script>\n  a();\n</script><script type="module" src="/x.js"></script></head>';

  it('erlaubt nur eigene Skripte und das eingebettete über seine Prüfsumme', () => {
    expect(part(contentSecurityPolicy(html, undefined), 'script-src')).toBe(`script-src 'self' ${sha('\n  a();\n')}`);
  });

  it('gleiche Prüfsumme unter Windows (CRLF) und bei GitHub (LF)', () => {
    expect(contentSecurityPolicy(html.replace(/\n/g, '\r\n'), undefined)).toBe(contentSecurityPolicy(html, undefined));
  });

  it('Verbindungen nur zur App und zum Supabase-Projekt, auch für Signale (wss)', () => {
    expect(part(contentSecurityPolicy(html, 'https://probe.supabase.co/'), 'connect-src')).toBe(
      "connect-src 'self' https://probe.supabase.co wss://probe.supabase.co",
    );
  });

  it('Fotos über blob: und data:, kein eval, sonst alles zu', () => {
    const policy = contentSecurityPolicy(html, undefined);
    expect(part(policy, 'img-src')).toBe("img-src 'self' blob: data:");
    expect(part(policy, 'media-src')).toBe('media-src blob:');
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toContain('unsafe-eval');
  });
});

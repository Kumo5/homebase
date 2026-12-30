import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

/**
 * Content-Security-Policy der gebauten App (GitHub Pages kann keine eigenen Kopfzeilen senden, deshalb als <meta>).
 * - Skripte nur aus der App selbst; das kleine Hell/Dunkel-Skript in index.html über seine Prüfsumme.
 * - Verbindungen nur zur App und zum eigenen Supabase-Projekt (https und wss für die Signale).
 * - Bilder: App, blob: (Fotos) und data: (kleine eingebettete Bilder, später der QR-Code).
 * - Stile brauchen 'unsafe-inline': Editor und Meldungen fügen selbst <style> ein.
 * Im Entwicklungsmodus gilt sie nicht (Vite braucht dort eingefügte Skripte).
 */
export function contentSecurityPolicy(html: string, supabaseUrl: string | undefined): string {
  // Browser wandeln CRLF vor der Prüfung in LF um. Unter Windows stehen CRLF in der Datei, bei GitHub nicht.
  const text = html.replace(/\r\n?/g, '\n');
  const hashes = [...text.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`,
  );
  const server = supabaseUrl ? new URL(supabaseUrl).origin : null;
  return [
    "default-src 'none'",
    ["script-src 'self'", ...hashes].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    // Aufnahmen in Notizen: nur aus dem Gerät, nie von einer fremden Adresse
    "media-src blob:",
    "font-src 'self'",
    ["connect-src 'self'", ...(server ? [server, server.replace(/^http/, 'ws')] : [])].join(' '),
    "manifest-src 'self'",
    "worker-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
}

const CHARSET = '<meta charset="UTF-8" />';

export function cspPlugin(supabaseUrl: string | undefined): Plugin {
  return {
    name: 'homebase-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        // Direkt nach der Zeichenkodierung, also vor jedem Skript: Die Regel gilt nur für das, was danach kommt
        if (!html.includes(CHARSET)) throw new Error('index.html: meta charset nicht gefunden, CSP fehlt');
        return html.replace(CHARSET, () => `${CHARSET}\n    <meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(html, supabaseUrl)}" />`);
      },
    },
  };
}

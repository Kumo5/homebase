import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import type { Plugin } from 'vite';
import { cspPlugin } from './csp.ts';
import { SHARE_PARAMS } from './src/shared/pwa/shareParams.ts';

// Die App läuft auf GitHub Pages unter https://kumo5.github.io/homebase/ –
// deshalb liegt alles unter dem Unterpfad /homebase/ (auch lokal).
const BASE = '/homebase/';
const APP_VERSION = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version;

/**
 * Zweites Manifest ohne die Festlegung auf hochkant, für iPad, Android-Tablets und PC. Die Seite tauscht den Verweis (src/shared/lib/device.ts).
 * Alles andere, auch die `id`, bleibt gleich: Es ist dieselbe App.
 */
const freeManifest: Plugin = {
  name: 'homebase-manifest-frei',
  apply: 'build',
  enforce: 'post',
  generateBundle(_, bundle) {
    const own = bundle['manifest.webmanifest'];
    if (own?.type !== 'asset') throw new Error('manifest.webmanifest nicht gefunden');
    const { orientation, ...rest } = JSON.parse(String(own.source)) as Record<string, unknown>;
    if (orientation !== 'portrait') throw new Error('manifest.webmanifest: orientation fehlt');
    this.emitFile({ type: 'asset', fileName: 'manifest-frei.webmanifest', source: JSON.stringify(rest) });
  },
};

export default defineConfig(({ mode }) => ({
  base: BASE,
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  plugins: [
    react(),
    tailwindcss(),
    cspPlugin(loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL),
    VitePWA({
      // Neue Versionen werden nicht still eingespielt: Die App fragt „Neue Version verfügbar – aktualisieren“.
      registerType: 'prompt',
      manifest: {
        id: BASE,
        name: 'HOMEBASE',
        short_name: 'HOMEBASE',
        description: 'Die Zentrale für deinen Haushalt: Einkauf, Vorrat, Aufgaben, Termine und mehr.',
        lang: 'de',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        // Handy nur hochkant (Wunsch vom 2026-12-26); Android sperrt damit das Drehen der installierten App
        orientation: 'portrait',
        // Teilen-Menü am Android: Link oder Text öffnet den Rezept-Import (src/shared/pwa/shareTarget.ts)
        share_target: { action: BASE, method: 'GET', params: SHARE_PARAMS },
        background_color: '#F3F4EF',
        // Farben müssen zu src/styles/tokens.css passen (Manifest kann keine CSS-Variablen lesen).
        // theme_color = Salbei (Titelleiste der installierten App am PC), background_color = Starthintergrund.
        theme_color: '#4F6B55',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Alles, was die App zum Starten braucht, wird vorab gespeichert → Start komplett offline.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // Benachrichtigungen empfangen und öffnen
        importScripts: ['push-sw.js'],
        // Beim allerersten Besuch sofort die Kontrolle übernehmen – sonst ginge offline erst nach einem Neuladen alles.
        // Updates warten trotzdem auf „Aktualisieren“ (kein skipWaiting).
        clientsClaim: true,
      },
    }),
    freeManifest,
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    rolldownOptions: {
      output: {
        // Große Bibliotheken in eigene Dateien: Nach einem App-Update bleiben sie im Browser-Cache,
        // nur der geänderte App-Code wird neu geladen.
        codeSplitting: {
          groups: [
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/ },
            { name: 'dexie', test: /node_modules[\\/](dexie|dexie-react-hooks)[\\/]/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'csp.test.ts'],
    environment: 'node',
    // Der Kontrast-Test der Notizfarben liest die echten Farbwerte
    css: { include: [/tokens\.css/] },
  },
}));

/// <reference types="vite/client" />

/** Versionsnummer aus package.json, beim Bauen eingesetzt (siehe vite.config.ts). */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

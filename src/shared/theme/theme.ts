/**
 * Hell/Dunkel-Logik ohne React, damit sie testbar ist.
 * Die Wahl gilt je Gerät und liegt im localStorage (dieselbe Taste liest auch das kleine Skript in index.html).
 */
export const THEME_STORAGE_KEY = 'homebase.theme';

export const THEME_PREFERENCES = ['system', 'light', 'dark'] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = 'light' | 'dark';

export function parseThemePreference(value: string | null | undefined): ThemePreference {
  return THEME_PREFERENCES.includes(value as ThemePreference) ? (value as ThemePreference) : 'system';
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === 'system') return systemPrefersDark ? 'dark' : 'light';
  return preference;
}

// Muss zu --background in src/styles/tokens.css passen. Der Meta-Tag färbt im Browser die Leiste
// passend zum Seitenhintergrund (ruhiger als Salbei); das Manifest nutzt bewusst Salbei.
export const THEME_COLOR: Record<ResolvedTheme, string> = {
  light: '#F3F4EF',
  dark: '#191C1A',
};

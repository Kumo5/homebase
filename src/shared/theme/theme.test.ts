import { describe, expect, it } from 'vitest';
import { parseThemePreference, resolveTheme } from './theme';

describe('Hell/Dunkel', () => {
  it('folgt dem System, wenn nichts gewählt ist', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('eine manuelle Wahl gewinnt gegen das System', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('ungültige oder fehlende gespeicherte Werte werden zu „system“', () => {
    expect(parseThemePreference(null)).toBe('system');
    expect(parseThemePreference('lila')).toBe('system');
    expect(parseThemePreference('dark')).toBe('dark');
  });
});

import { describe, expect, it } from 'vitest';
import { buildNavigation } from './navigation';

type M = { id: string; nav: 'start' | 'primary' | 'more' | 'home'; order: number; hideable: boolean };
const m = (id: string, nav: M['nav'], order: number, hideable = true): M => ({ id, nav, order, hideable });

const ids = (list: M[]) => list.map((x) => x.id);

describe('buildNavigation', () => {
  const modules = [
    m('settings', 'home', 99, false),
    m('notes', 'more', 30),
    m('dashboard', 'start', 0, false),
    m('tasks', 'primary', 20),
    m('pantry', 'more', 20),
    m('shopping', 'primary', 10),
  ];

  it('Standard: Hauptbereiche in der Leiste, alle Bereiche in der Übersicht, Einstellungen nur über Start', () => {
    const nav = buildNavigation(modules, new Set(), null);
    expect(nav.start?.id).toBe('dashboard');
    expect(ids(nav.bar)).toEqual(['shopping', 'tasks']);
    expect(ids(nav.areas)).toEqual(['shopping', 'tasks', 'pantry', 'notes']);
    expect(ids(nav.fromHome)).toEqual(['settings']);
  });

  it('eigene Belegung in eigener Reihenfolge, auch ganz leer', () => {
    expect(ids(buildNavigation(modules, new Set(), ['notes', 'shopping']).bar)).toEqual(['notes', 'shopping']);
    const empty = buildNavigation(modules, new Set(), []);
    expect(empty.bar).toEqual([]);
    expect(empty.areas).toHaveLength(4);
  });

  it('Bereiche aus der Leiste stehen trotzdem in der Übersicht', () => {
    expect(ids(buildNavigation(modules, new Set(), ['pantry']).areas)).toContain('pantry');
  });

  it('in den Einstellungen ausgeblendete Bereiche fehlen überall, nicht ausblendbare bleiben', () => {
    const nav = buildNavigation(modules, new Set(['tasks', 'dashboard', 'settings']), ['tasks', 'pantry']);
    expect(ids(nav.bar)).toEqual(['pantry']);
    expect(ids(nav.areas)).not.toContain('tasks');
    expect(nav.start?.id).toBe('dashboard');
    expect(ids(nav.fromHome)).toEqual(['settings']);
  });

  it('höchstens drei Plätze; Unbekanntes, Start und Einstellungen kommen nicht in die Leiste', () => {
    const nav = buildNavigation(modules, new Set(), ['neu', 'settings', 'dashboard', 'notes', 'pantry', 'tasks', 'shopping']);
    expect(ids(nav.bar)).toEqual(['notes', 'pantry', 'tasks']);
  });
});

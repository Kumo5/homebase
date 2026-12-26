import { describe, expect, it } from 'vitest';
import { buildNavigation } from './navigation';

type M = { id: string; nav: 'start' | 'primary' | 'more' | 'home'; order: number; hideable: boolean };
const m = (id: string, nav: M['nav'], order: number, hideable = true): M => ({ id, nav, order, hideable });

const own = (side: string[] | null) => ({ side, sideKnown: null });
const ids = (list: M[]) => list.map((x) => x.id);

const many = ['neu', 'settings', 'dashboard', 'notes', 'pantry', 'tasks', 'shopping'];

describe('buildNavigation', () => {
  const modules = [
    m('settings', 'home', 99, false),
    m('notes', 'more', 30),
    m('dashboard', 'start', 0, false),
    m('tasks', 'primary', 20),
    m('pantry', 'more', 20),
    m('shopping', 'primary', 10),
  ];

  it('Standard: alle Bereiche in Seitenleiste und Übersicht, Einstellungen extra', () => {
    const nav = buildNavigation(modules, new Set(), own(null));
    expect(nav.start?.id).toBe('dashboard');
    expect(ids(nav.areas)).toEqual(['shopping', 'tasks', 'pantry', 'notes']);
    expect(ids(nav.side)).toEqual(['shopping', 'tasks', 'pantry', 'notes']);
    expect(ids(nav.fromHome)).toEqual(['settings']);
  });

  it('eigene Belegung in eigener Reihenfolge, auch ganz leer; die Übersicht und die Einstellungen bleiben', () => {
    expect(ids(buildNavigation(modules, new Set(), own(['notes', 'shopping'])).side)).toEqual(['notes', 'shopping']);
    const empty = buildNavigation(modules, new Set(), own([]));
    expect(empty.side).toEqual([]);
    expect(empty.areas).toHaveLength(4);
    expect(ids(empty.fromHome)).toEqual(['settings']);
  });

  it('in den Einstellungen ausgeblendete Bereiche fehlen überall, nicht ausblendbare bleiben', () => {
    const nav = buildNavigation(modules, new Set(['tasks', 'dashboard', 'settings']), own(['notes', 'tasks', 'pantry']));
    expect(ids(nav.side)).toEqual(['notes', 'pantry']);
    expect(ids(nav.areas)).not.toContain('tasks');
    expect(nav.start?.id).toBe('dashboard');
    expect(ids(nav.fromHome)).toEqual(['settings']);
  });

  it('Unbekanntes, Start und Einstellungen kommen nicht in die Leiste', () => {
    expect(ids(buildNavigation(modules, new Set(), own(many)).side)).toEqual(['notes', 'pantry', 'tasks', 'shopping']);
  });
});

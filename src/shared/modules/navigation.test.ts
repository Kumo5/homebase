import { describe, expect, it } from 'vitest';
import { buildNavigation } from './navigation';

type M = { id: string; nav: 'start' | 'primary' | 'more' | 'home'; order: number; hideable: boolean };
const m = (id: string, nav: M['nav'], order: number, hideable = true): M => ({ id, nav, order, hideable });

const bars = (bar: string[] | null, side: string[] | null) => ({ bar, side, barKnown: null, sideKnown: null });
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

  it('Standard: Hauptbereiche in der Leiste, alle Bereiche in Seitenleiste und Übersicht, Einstellungen extra', () => {
    const nav = buildNavigation(modules, new Set(), bars(null, null));
    expect(nav.start?.id).toBe('dashboard');
    expect(ids(nav.bar)).toEqual(['shopping', 'tasks']);
    expect(ids(nav.areas)).toEqual(['shopping', 'tasks', 'pantry', 'notes']);
    expect(ids(nav.side)).toEqual(['shopping', 'tasks', 'pantry', 'notes']);
    expect(ids(nav.fromHome)).toEqual(['settings']);
  });

  it('eigene Belegung in eigener Reihenfolge, auch ganz leer', () => {
    expect(ids(buildNavigation(modules, new Set(), bars(['notes', 'shopping'], null)).bar)).toEqual(['notes', 'shopping']);
    const empty = buildNavigation(modules, new Set(), bars([], null));
    expect(empty.bar).toEqual([]);
    expect(empty.areas).toHaveLength(4);
  });

  it('Bereiche aus der Leiste stehen trotzdem in der Übersicht', () => {
    expect(ids(buildNavigation(modules, new Set(), bars(['pantry'], [])).areas)).toContain('pantry');
  });

  it('in den Einstellungen ausgeblendete Bereiche fehlen überall, nicht ausblendbare bleiben', () => {
    const nav = buildNavigation(modules, new Set(['tasks', 'dashboard', 'settings']), bars(['tasks', 'pantry'], ['notes', 'tasks', 'pantry']));
    expect(ids(nav.bar)).toEqual(['pantry']);
    expect(ids(nav.side)).toEqual(['notes', 'pantry']);
    expect(ids(nav.areas)).not.toContain('tasks');
    expect(nav.start?.id).toBe('dashboard');
    expect(ids(nav.fromHome)).toEqual(['settings']);
  });

  it('höchstens vier Plätze; Unbekanntes, Start und Einstellungen kommen nicht in die Leiste', () => {
    const nav = buildNavigation(modules, new Set(), bars(many, many));
    expect(ids(nav.bar)).toEqual(['notes', 'pantry', 'tasks', 'shopping']);
    expect(ids(buildNavigation([...modules, m('finance', 'more', 40)], new Set(), bars([...many, 'finance'], many)).bar)).toHaveLength(4);
    // Die Seitenleiste hat keine Höchstzahl
    expect(ids(nav.side)).toEqual(['notes', 'pantry', 'tasks', 'shopping']);
  });

  it('Seitenleiste ist unabhängig von der Handy-Leiste, Einstellungen bleiben auch bei leerer Leiste', () => {
    const nav = buildNavigation(modules, new Set(), bars(['notes'], []));
    expect(ids(nav.bar)).toEqual(['notes']);
    expect(nav.side).toEqual([]);
    expect(ids(nav.fromHome)).toEqual(['settings']);
  });
});

import { describe, expect, it } from 'vitest';
import { buildNavigation } from './navigation';

type M = { id: string; nav: 'start' | 'primary' | 'more' | 'home'; order: number; hideable: boolean };
const m = (id: string, nav: M['nav'], order: number, hideable = true): M => ({ id, nav, order, hideable });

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
    const nav = buildNavigation(modules, new Set(), { bar: null, side: null });
    expect(nav.start?.id).toBe('dashboard');
    expect(ids(nav.bar)).toEqual(['shopping', 'tasks']);
    expect(ids(nav.areas)).toEqual(['shopping', 'tasks', 'pantry', 'notes']);
    expect(ids(nav.side)).toEqual(['shopping', 'tasks', 'pantry', 'notes']);
    expect(ids(nav.fromHome)).toEqual(['settings']);
  });

  it('eigene Belegung in eigener Reihenfolge, auch ganz leer', () => {
    expect(ids(buildNavigation(modules, new Set(), { bar: ['notes', 'shopping'], side: null }).bar)).toEqual(['notes', 'shopping']);
    const empty = buildNavigation(modules, new Set(), { bar: [], side: null });
    expect(empty.bar).toEqual([]);
    expect(empty.areas).toHaveLength(4);
  });

  it('Bereiche aus der Leiste stehen trotzdem in der Übersicht', () => {
    expect(ids(buildNavigation(modules, new Set(), { bar: ['pantry'], side: [] }).areas)).toContain('pantry');
  });

  it('in den Einstellungen ausgeblendete Bereiche fehlen überall, nicht ausblendbare bleiben', () => {
    const nav = buildNavigation(modules, new Set(['tasks', 'dashboard', 'settings']), { bar: ['tasks', 'pantry'], side: ['notes', 'tasks', 'pantry'] });
    expect(ids(nav.bar)).toEqual(['pantry']);
    expect(ids(nav.side)).toEqual(['notes', 'pantry']);
    expect(ids(nav.areas)).not.toContain('tasks');
    expect(nav.start?.id).toBe('dashboard');
    expect(ids(nav.fromHome)).toEqual(['settings']);
  });

  it('höchstens drei Plätze; Unbekanntes, Start und Einstellungen kommen nicht in die Leiste', () => {
    const nav = buildNavigation(modules, new Set(), { bar: many, side: many });
    expect(ids(nav.bar)).toEqual(['notes', 'pantry', 'tasks']);
    // Die Seitenleiste hat keine Höchstzahl
    expect(ids(nav.side)).toEqual(['notes', 'pantry', 'tasks', 'shopping']);
  });

  it('Seitenleiste ist unabhängig von der Handy-Leiste, Einstellungen bleiben auch bei leerer Leiste', () => {
    const nav = buildNavigation(modules, new Set(), { bar: ['notes'], side: [] });
    expect(ids(nav.bar)).toEqual(['notes']);
    expect(nav.side).toEqual([]);
    expect(ids(nav.fromHome)).toEqual(['settings']);
  });
});

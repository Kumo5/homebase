import { describe, expect, it } from 'vitest';
import { buildNavigation } from './navigation';

type M = { id: string; nav: 'primary' | 'more'; order: number; hideable: boolean };
const m = (id: string, nav: M['nav'], order: number, hideable = true): M => ({ id, nav, order, hideable });

const ids = (list: M[]) => list.map((x) => x.id);

describe('buildNavigation', () => {
  const modules = [
    m('settings', 'more', 99, false),
    m('calendar', 'primary', 4),
    m('dashboard', 'primary', 1, false),
    m('notes', 'more', 10),
    m('shopping', 'primary', 2),
    m('tasks', 'primary', 3),
  ];

  it('sortiert Hauptbereiche in die untere Leiste, den Rest nach „Mehr“', () => {
    const nav = buildNavigation(modules, new Set());
    expect(ids(nav.bottom)).toEqual(['dashboard', 'shopping', 'tasks', 'calendar']);
    expect(ids(nav.more)).toEqual(['notes', 'settings']);
    expect(ids(nav.sidebar)).toEqual(['dashboard', 'shopping', 'tasks', 'calendar', 'notes', 'settings']);
  });

  it('blendet ausgeblendete Module überall aus', () => {
    const nav = buildNavigation(modules, new Set(['tasks', 'notes']));
    expect(ids(nav.bottom)).toEqual(['dashboard', 'shopping', 'calendar']);
    expect(ids(nav.more)).toEqual(['settings']);
    expect(ids(nav.sidebar)).not.toContain('tasks');
  });

  it('nicht ausblendbare Module bleiben immer sichtbar', () => {
    const nav = buildNavigation(modules, new Set(['dashboard', 'settings']));
    expect(ids(nav.bottom)).toContain('dashboard');
    expect(ids(nav.more)).toContain('settings');
  });

  it('zu viele Hauptbereiche rutschen nach „Mehr“', () => {
    const nav = buildNavigation([...modules, m('pantry', 'primary', 5)], new Set());
    expect(nav.bottom).toHaveLength(4);
    expect(ids(nav.more)[0]).toBe('pantry');
  });

  it('funktioniert mit nur Start und Einstellungen (Stand Phase 1a)', () => {
    const nav = buildNavigation([m('dashboard', 'primary', 1, false), m('settings', 'more', 99, false)], new Set());
    expect(ids(nav.bottom)).toEqual(['dashboard']);
    expect(ids(nav.more)).toEqual(['settings']);
  });
});

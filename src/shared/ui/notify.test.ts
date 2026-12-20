import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sonner = vi.hoisted(() => {
  const fn = vi.fn() as ReturnType<typeof vi.fn> & {
    error: ReturnType<typeof vi.fn>;
    dismiss: ReturnType<typeof vi.fn>;
    getToasts: ReturnType<typeof vi.fn>;
  };
  fn.error = vi.fn();
  fn.dismiss = vi.fn();
  fn.getToasts = vi.fn(() => [{ id: 1 }, { id: 'pwa-update' }]);
  return fn;
});
vi.mock('sonner', () => ({ toast: sonner }));

import { getNoticeLevel, notify, NOTICE_STORAGE_KEY, parseNoticeLevel, setNoticeLevel, type NoticeLevel } from './notify';

const store = new Map<string, string>();
const original = globalThis.localStorage;

beforeEach(() => {
  store.clear();
  sonner.mockClear();
  sonner.error.mockClear();
  sonner.dismiss.mockClear();
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    configurable: true,
  });
});
afterEach(() => {
  Object.defineProperty(globalThis, 'localStorage', { value: original, configurable: true });
});

function showAll() {
  notify.undo('Gelöscht', () => undefined);
  notify.important('Als Gast nur ansehen');
  notify.info('Steht schon auf der Liste');
  notify.error('Speichern fehlgeschlagen');
  return { shown: sonner.mock.calls.map((c) => c[0] as string), errors: sonner.error.mock.calls.length };
}

describe('Hinweise: drei Stufen', () => {
  it('ohne Einstellung (oder mit Unsinn) gilt „Alle“', () => {
    expect(getNoticeLevel()).toBe('all');
    store.set(NOTICE_STORAGE_KEY, 'quatsch');
    expect(getNoticeLevel()).toBe('all');
    expect(parseNoticeLevel(null)).toBe('all');
  });

  it.each<[NoticeLevel, string[]]>([
    ['all', ['Gelöscht', 'Als Gast nur ansehen', 'Steht schon auf der Liste']],
    ['fewer', ['Gelöscht', 'Als Gast nur ansehen']],
    ['none', []],
  ])('„%s“ zeigt genau die passenden Meldungen, Fehler immer', (level, expected) => {
    setNoticeLevel(level);
    expect(store.get(NOTICE_STORAGE_KEY)).toBe(level);
    expect(showAll()).toEqual({ shown: expected, errors: 1 });
  });

  it('Rückgängig hat einen Knopf und kurze Anzeigedauer', () => {
    const onUndo = vi.fn();
    notify.undo('Gelöscht', onUndo, 'Zusatz');
    const options = sonner.mock.calls[0]![1] as { duration: number; description: string; action: { onClick: () => void } };
    expect(options.duration).toBe(4000);
    expect(options.description).toBe('Zusatz');
    options.action.onClick();
    expect(onUndo).toHaveBeenCalledOnce();
  });

  it('„Keine“ räumt offene Meldungen sofort weg, die Frage nach einer neuen Version bleibt', () => {
    setNoticeLevel('fewer');
    expect(sonner.dismiss).not.toHaveBeenCalled();
    setNoticeLevel('none');
    expect(sonner.dismiss.mock.calls).toEqual([[1]]);
  });
});

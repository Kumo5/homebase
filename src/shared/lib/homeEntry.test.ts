import { describe, expect, it } from 'vitest';
import { stepsHome, trackHome } from './homeEntry';

type Entry = { state: unknown; hash: string };

/** Verlauf eines Tabs, soweit ihn der Router benutzt */
function tab(hash: string, state: unknown = { usr: null, key: 'a', idx: 0 }) {
  const entries: Entry[] = [{ hash, state }];
  let at = 0;
  const store = new Map<string, string>();
  const hashOf = (url?: string | URL | null) => String(url);
  const win = {
    get location() {
      return { hash: entries[at]!.hash };
    },
    history: {
      get state() {
        return entries[at]!.state;
      },
      replaceState: (next: unknown, _: string, url?: string | URL | null) => void (entries[at] = { state: next, hash: hashOf(url) }),
      pushState: (next: unknown, _: string, url?: string | URL | null) => {
        entries.splice(at + 1, Infinity, { state: next, hash: hashOf(url) });
        at++;
      },
    },
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
  } as unknown as Parameters<typeof trackHome>[0];
  const open = (next: string, usr: unknown = null) => {
    win.history.pushState({ usr, key: next, idx: at + 1 }, '', next);
    trackHome(win, true);
  };
  const back = (steps = 1) => {
    at -= steps;
    trackHome(win, true);
  };
  trackHome(win, true);
  return { win, entries, open, back, hash: () => entries[at]!.hash };
}

describe('Start liegt am Handy unter dem offenen Bereich', () => {
  it('von der Startseite aus: nichts wird eingefügt, das Haus geht genau dorthin zurück', () => {
    const t = tab('#/');
    t.open('#/einkauf');
    t.open('#/einkauf?liste=1');
    expect(t.entries).toHaveLength(3);
    expect(stepsHome(t.win)).toBe(-2);
  });
  it('direkt in einem Bereich geöffnet: Start kommt darunter, Adresse und Zustand bleiben', () => {
    const t = tab('#/notizen?notiz=1', { usr: { from: 'liste' }, key: 'x', idx: 0 });
    expect(t.entries.map((e) => e.hash)).toEqual(['#/', '#/notizen?notiz=1']);
    expect(t.win.history.state).toEqual({ usr: { from: 'liste' }, key: 'x', idx: 1 });
    expect(stepsHome(t.win)).toBe(-1);
  });
  it('erneutes Prüfen und Neuladen fügen nichts doppelt ein', () => {
    const t = tab('#/notizen');
    trackHome(t.win, true);
    trackHome(t.win, true);
    expect(t.entries).toHaveLength(2);
  });
  it('ein Blatt über der Startseite zählt nicht als Startseite', () => {
    const t = tab('#/');
    t.open('#/', { overlay: 'home-edit' });
    t.open('#/einstellungen');
    expect(stepsHome(t.win)).toBe(-2);
  });
  it('auf der Startseite und auf iPad/PC wird nichts eingefügt', () => {
    expect(stepsHome(tab('#/').win)).toBeNull();
    const pc = tab('#/');
    pc.open('#/einkauf');
    pc.back();
    expect(pc.hash()).toBe('#/');
    const other = tab('#/');
    other.win.sessionStorage.setItem('homebase.homeIdx', '5');
    other.win.history.pushState({ idx: 1 }, '', '#/vorrat');
    trackHome(other.win, false);
    expect(other.entries).toHaveLength(2);
    expect(stepsHome(other.win)).toBeNull();
  });
});

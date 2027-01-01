import { describe, expect, it, vi } from 'vitest';
import { createBackCloses } from './backCloses';

/** Tab mit Verlauf 0…n; der Router hört wie im Browser nach dem Abfangen zu */
function tab(steps: number) {
  let at = steps;
  let last = steps;
  let first: ((event: Event) => void) | null = null;
  const router = vi.fn();
  const pop = (to: number) => {
    at = to;
    let stopped = false;
    first?.({ stopImmediatePropagation: () => void (stopped = true) } as Event);
    if (!stopped) router(at);
  };
  const win = {
    history: {
      get state() {
        return { idx: at };
      },
      go: (by: number) => pop(at + by),
      back: () => pop(at - 1),
    },
    addEventListener: (_: string, listener: (event: Event) => void) => void (first = listener),
    setTimeout: () => 1,
    clearTimeout: () => undefined,
  } as unknown as Parameters<typeof createBackCloses>[0];
  const back = createBackCloses(win);
  return { win, back, router, userBack: () => pop(at - 1), push: () => void (at = ++last), at: () => at };
}

describe('Zurück schließt zuerst das Blatt', () => {
  it('schließt es, ohne dass Router oder Verlauf etwas merken', () => {
    const { back, router, userBack, at } = tab(2);
    const seen: number[] = [];
    const remove = back.add(() => {
      seen.push(at());
      remove();
    });
    userBack();
    expect(seen).toEqual([2]);
    expect(router).not.toHaveBeenCalled();
    userBack();
    expect(router).toHaveBeenCalledWith(1);
  });

  it('schließt bei zwei Fenstern das obere und fragt erneut, solange eines offen bleibt', () => {
    const { back, router, userBack } = tab(1);
    const lower = vi.fn();
    const upper = vi.fn();
    back.add(lower);
    const remove = back.add(upper);
    userBack();
    userBack();
    expect(upper).toHaveBeenCalledTimes(2);
    remove();
    userBack();
    expect(lower).toHaveBeenCalledTimes(1);
    expect(router).not.toHaveBeenCalled();
  });

  it('lässt Schritte durch, die die App selbst geht', () => {
    const { win, back, router } = tab(2);
    const close = vi.fn();
    back.add(close);
    win.history.go(-1);
    expect(close).not.toHaveBeenCalled();
    expect(router).toHaveBeenCalledWith(1);
  });

  it('lässt einen eigenen Schritt über dem Blatt zuerst schließen', () => {
    const { back, router, userBack, push } = tab(1);
    const close = vi.fn();
    back.add(close);
    push();
    userBack();
    expect(close).not.toHaveBeenCalled();
    expect(router).toHaveBeenCalledWith(1);
    userBack();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('schließt ein Blatt, das noch vor dem eigenen Schritt aufging, auf der neuen Seite', () => {
    const { win, back, userBack, at } = tab(3);
    const seen: number[] = [];
    back.add(() => seen.push(at()));
    win.history.go(-1);
    userBack();
    expect(seen).toEqual([2]);
  });

  it('rechnet mit, wenn der Start daruntergelegt wird', () => {
    const { back, userBack, push } = tab(0);
    const close = vi.fn();
    back.add(close);
    push();
    back.shift(1);
    userBack();
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe('Adresse von außen (Meldung auf iPhone und iPad)', () => {
  /** Verlauf mit Nummern; `undefined` ist ein Schritt, den der Browser selbst gemacht hat */
  function outside(held: boolean, silent = false) {
    let timer: () => void = () => undefined;
    const entries: { idx?: number; hash: string }[] = [{ idx: 0, hash: '#/aufgaben' }];
    let at = 0;
    let first: ((event: Event) => void) | null = null;
    const router = vi.fn();
    const open = vi.fn();
    const pop = () => {
      let stopped = false;
      first?.({ stopImmediatePropagation: () => void (stopped = true) } as Event);
      if (!stopped) router(entries[at]!.hash);
    };
    const win = {
      history: {
        get state() {
          return entries[at]!.idx === undefined ? null : { idx: entries[at]!.idx };
        },
        go: (by: number) => {
          if (silent) return;
          at += by;
          pop();
        },
      },
      get location() {
        return { hash: entries[at]!.hash };
      },
      addEventListener: (_: string, listener: (event: Event) => void) => void (first = listener),
      setTimeout: (run: () => void) => ((timer = run), 1),
      clearTimeout: () => undefined,
    } as unknown as Parameters<typeof createBackCloses>[0];
    createBackCloses(win, { held: () => held, open });
    entries.push({ hash: '#/heute' });
    at = 1;
    pop();
    return { router, open, at: () => at, later: () => timer() };
  }

  it('wartet bei Ungespeichertem: Die Seite bleibt, das Ziel wird gemeldet', () => {
    const { router, open, at } = outside(true);
    expect(router).not.toHaveBeenCalled();
    expect(at()).toBe(0);
    expect(open).toHaveBeenCalledExactlyOnceWith('/heute');
  });

  it('verschluckt kein späteres Zurück, wenn der Browser keinen Schritt zurückgeht', () => {
    const { open, later } = outside(true, true);
    expect(open).not.toHaveBeenCalled();
    later();
    expect(open).toHaveBeenCalledExactlyOnceWith('/heute');
  });

  it('öffnet sonst sofort', () => {
    const { router, open } = outside(false);
    expect(router).toHaveBeenCalledWith('#/heute');
    expect(open).not.toHaveBeenCalled();
  });
});

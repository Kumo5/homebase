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

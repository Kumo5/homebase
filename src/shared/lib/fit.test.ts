import { describe, expect, it } from 'vitest';
import { fit } from './fit';

describe('fit', () => {
  it('bis zur Höchstzahl alles, darüber bleibt eine Zeile für den Rest', () => {
    expect(fit([1, 2, 3, 4, 5], 5)).toEqual({ shown: [1, 2, 3, 4, 5], more: 0 });
    expect(fit([1, 2, 3, 4, 5, 6], 5)).toEqual({ shown: [1, 2, 3, 4], more: 2 });
    expect(fit([], 5)).toEqual({ shown: [], more: 0 });
  });
  it('kürzt nie, was stehen bleiben muss', () => {
    const items = ['a', 'b', 'c', 'd', 'e', 'f', 'AUFGABEN'];
    expect(fit(items, 5, (x) => x === 'AUFGABEN')).toEqual({ shown: ['a', 'b', 'c', 'AUFGABEN'], more: 3 });
  });
});

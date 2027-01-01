import { expect, it, vi } from 'vitest';
import { holdSheet, isHeld, whenSaved } from './unsaved';

const soon = () => new Promise((done) => setTimeout(done, 5));

it('öffnet gleich, wenn nichts offen ist, sonst erst nach dem letzten Blatt und nur das letzte Ziel', async () => {
  const first = vi.fn();
  expect(whenSaved(first)).toBe(true);
  expect(first).toHaveBeenCalledOnce();

  const [a, b] = [holdSheet(), holdSheet()];
  const [old, next] = [vi.fn(), vi.fn()];
  expect(whenSaved(old)).toBe(false);
  expect(whenSaved(next)).toBe(false);
  a();
  await soon();
  expect(isHeld()).toBe(true);
  expect(next).not.toHaveBeenCalled();
  b();
  await soon();
  expect(next).toHaveBeenCalledOnce();
  expect(old).not.toHaveBeenCalled();
});

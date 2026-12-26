import { describe, expect, it } from 'vitest';
import { createComparison } from './unsaved';

describe('Ungespeichertes erkennen', () => {
  it('fragt nur, wenn etwas anders ist als beim Öffnen', () => {
    const changed = createComparison();
    expect(changed({ name: 'Milch', tage: [1, 2] })).toBe(false);
    expect(changed({ name: 'Milch', tage: [1, 2] })).toBe(false);
    expect(changed({ name: 'Milch 2', tage: [1, 2] })).toBe(true);
    expect(changed({ name: 'Milch', tage: [2] })).toBe(true);
  });

  it('gilt wieder als unverändert, wenn man alles zurücknimmt', () => {
    const changed = createComparison();
    changed({ name: '' });
    expect(changed({ name: 'x' })).toBe(true);
    expect(changed({ name: '' })).toBe(false);
  });

  it('beginnt nach dem Laden oder Speichern neu', () => {
    const changed = createComparison();
    expect(changed(null)).toBe(false);
    expect(changed(['a'])).toBe(false);
    expect(changed(['a', 'b'])).toBe(true);
    expect(changed(null)).toBe(false);
    expect(changed(['a', 'b'])).toBe(false);
  });

  it('erkennt ein neues oder entferntes Foto', () => {
    const changed = createComparison();
    changed({ image: { kind: 'keep' } });
    expect(changed({ image: { kind: 'new', image: {} } })).toBe(true);
    expect(changed({ image: { kind: 'remove' } })).toBe(true);
  });
});

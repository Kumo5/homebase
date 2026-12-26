import { describe, expect, it } from 'vitest';
import { cloudNeed } from './indicator';

describe('Wölkchen am Handy', () => {
  it('Probleme sofort, Wartendes erst nach einer Weile, sonst nichts', () => {
    for (const phase of ['offline', 'auth', 'error'] as const) expect(cloudNeed(phase, 0)).toBe('now');
    expect(cloudNeed('waiting', 0)).toBe('soon');
    expect(cloudNeed('ok', 2)).toBe('soon');
    expect(cloudNeed('ok', 0)).toBe('no');
    expect(cloudNeed('idle', 0)).toBe('no');
  });
  it('während eines Abgleichs ändert sich nichts, sonst blinkte es', () => expect(cloudNeed('syncing', 3)).toBe('keep'));
});

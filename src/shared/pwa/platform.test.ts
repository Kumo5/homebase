import { describe, expect, it } from 'vitest';
import { isAppleMobile } from './platform';

describe('isAppleMobile', () => {
  it('erkennt iPhone', () => {
    expect(isAppleMobile('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', 5)).toBe(true);
  });
  it('erkennt iPad, das sich als Mac ausgibt', () => {
    expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true);
  });
  it('ein echter Mac und Android sind kein iPhone/iPad', () => {
    expect(isAppleMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false);
    expect(isAppleMobile('Mozilla/5.0 (Linux; Android 16; SM-S921B)', 5)).toBe(false);
  });
});

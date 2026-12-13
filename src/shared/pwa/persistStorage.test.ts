import { describe, expect, it, vi } from 'vitest';
import { requestPersistentStorage } from './persistStorage';

describe('requestPersistentStorage', () => {
  it('fragt nicht erneut, wenn der Speicher schon dauerhaft ist', async () => {
    const persist = vi.fn(async () => true);
    expect(await requestPersistentStorage({ persisted: async () => true, persist })).toBe(true);
    expect(persist).not.toHaveBeenCalled();
  });

  it('fragt an, wenn noch nicht dauerhaft', async () => {
    const persist = vi.fn(async () => true);
    expect(await requestPersistentStorage({ persisted: async () => false, persist })).toBe(true);
    expect(persist).toHaveBeenCalledOnce();
  });

  it('ohne Unterstützung oder bei Fehlern: false, kein Absturz', async () => {
    expect(await requestPersistentStorage(undefined)).toBe(false);
    expect(
      await requestPersistentStorage({
        persisted: async () => false,
        persist: async () => {
          throw new Error('nicht erlaubt');
        },
      }),
    ).toBe(false);
  });
});

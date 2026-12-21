import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_STORAGE_KEY } from '@/shared/supabase/client';
import { signOutThisDevice } from './auth';

const signOut = vi.fn();
vi.mock('@/shared/supabase/client', () => ({
  AUTH_STORAGE_KEY: 'homebase.auth',
  getSupabase: () => ({ auth: { signOut } }),
}));

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  store.set(AUTH_STORAGE_KEY, 'alte Sitzung');
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    removeItem: (k: string) => void store.delete(k),
  });
});

describe('Abmelden, wenn der Server nicht antwortet', () => {
  it('entfernt die gespeicherte Sitzung trotzdem', async () => {
    signOut.mockResolvedValue({ error: new Error('offline') });
    expect(await signOutThisDevice()).toBe(false);
    expect(store.has(AUTH_STORAGE_KEY)).toBe(false);
  });

  it('lässt eine Sitzung in Ruhe, die während des Wartens neu entstanden ist', async () => {
    signOut.mockImplementation(async () => {
      store.set(AUTH_STORAGE_KEY, 'neue Sitzung');
      throw new Error('offline');
    });
    await signOutThisDevice();
    expect(store.get(AUTH_STORAGE_KEY)).toBe('neue Sitzung');
  });
});

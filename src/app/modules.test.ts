import { describe, expect, it } from 'vitest';
import { checkUploadOrder } from '@/shared/sync/engine';
import { syncTables } from './modules';

describe('Modul-Registry', () => {
  it('die echten Sync-Tabellen laden Eltern vor Kindern hoch (Fremdschlüssel)', () => {
    expect(() => checkUploadOrder(syncTables)).not.toThrow();
    expect(syncTables.slice(0, 3).map((t) => t.name)).toEqual(['households', 'household_members', 'profiles']);
  });
});

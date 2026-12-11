import { describe, expect, it } from 'vitest';
import { AppError, toUserMessage } from './errors';
import { t } from '@/shared/i18n';

describe('toUserMessage', () => {
  it('nutzt den Text eines AppError', () => {
    expect(toUserMessage(new AppError('error.storageFull'))).toBe(t('error.storageFull'));
  });

  it('erkennt fehlende Verbindung', () => {
    expect(toUserMessage(new TypeError('Failed to fetch'))).toBe(t('error.offline'));
  });

  it('erkennt vollen Speicher', () => {
    expect(toUserMessage(new DOMException('voll', 'QuotaExceededError'))).toBe(t('error.storageFull'));
  });

  it('zeigt bei Unbekanntem eine allgemeine Meldung statt technischer Details', () => {
    expect(toUserMessage(new Error('relation "x" does not exist'))).toBe(t('error.unknown'));
    expect(toUserMessage('irgendwas')).toBe(t('error.unknown'));
  });
});

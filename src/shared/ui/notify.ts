import { useCallback, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { t } from '@/shared/i18n';

/**
 * Alle kurzen Meldungen der App laufen hier durch. Wie viele erscheinen, wählt man je Gerät
 * in den Einstellungen → Hinweise:
 * - „Alle“: Rückgängig-Meldungen, wichtige Hinweise und kleine Bestätigungen (info)
 * - „Weniger“: ohne die kleinen Bestätigungen
 * - „Keine“: nur noch Fehler (und die Frage nach einer neuen Version, siehe UpdatePrompt)
 * Selbstverständliche Aktionen (Abhaken, Speichern …) melden sich nie.
 */
export const NOTICE_STORAGE_KEY = 'homebase.notices';
export const NOTICE_LEVELS = ['all', 'fewer', 'none'] as const;
export type NoticeLevel = (typeof NOTICE_LEVELS)[number];

/** Die Frage nach einer neuen Version bleibt auch bei „Keine“ stehen (UpdatePrompt) */
export const UPDATE_TOAST_ID = 'pwa-update';

export const UNDO_MS = 4000;
export const INFO_MS = 3000;
export const ERROR_MS = 5000;

export function parseNoticeLevel(value: string | null | undefined): NoticeLevel {
  return NOTICE_LEVELS.includes(value as NoticeLevel) ? (value as NoticeLevel) : 'all';
}

const listeners = new Set<() => void>();

export function getNoticeLevel(): NoticeLevel {
  try {
    return parseNoticeLevel(localStorage.getItem(NOTICE_STORAGE_KEY));
  } catch {
    return 'all';
  }
}

export function setNoticeLevel(level: NoticeLevel) {
  try {
    localStorage.setItem(NOTICE_STORAGE_KEY, level);
  } catch {
    // privater Modus: gilt dann nur bis zum Neuladen nicht dauerhaft
  }
  if (level === 'none') {
    for (const open of toast.getToasts()) if (open.id !== UPDATE_TOAST_ID) toast.dismiss(open.id);
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export function useNoticeLevel() {
  const level = useSyncExternalStore(subscribe, getNoticeLevel, getNoticeLevel);
  const set = useCallback((next: NoticeLevel) => setNoticeLevel(next), []);
  return { level, setLevel: set };
}

export const notify = {
  /** Löschen, Entfernen, Aufbrauchen, automatisches Nachkaufen: mit „Rückgängig“ (nicht bei „Keine“) */
  undo(message: string, onUndo: () => void, description?: string) {
    if (getNoticeLevel() === 'none') return;
    toast(message, { duration: UNDO_MS, description, action: { label: t('common.undo'), onClick: onUndo } });
  },
  /** erklärt etwas Unerwartetes (Gast, Haushalt weg); nicht bei „Keine“ */
  important(message: string) {
    if (getNoticeLevel() === 'none') return;
    toast(message, { duration: ERROR_MS });
  },
  /** kleine Bestätigung; nur bei „Alle“ */
  info(message: string) {
    if (getNoticeLevel() !== 'all') return;
    toast(message, { duration: INFO_MS });
  },
  /** Fehler erscheinen immer */
  error(message: string) {
    toast.error(message, { duration: ERROR_MS });
  },
};

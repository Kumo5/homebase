import { AUDIO_MAX_BYTES } from '@/shared/files/photoCheck';
import type { PreparedFile } from '@/shared/files/types';

/** Höchstdauer (Wunsch 2026-12-30) */
export const AUDIO_MAX_SECONDS = 5 * 60;
/** Sprache, nicht Musik: 0,24 MB je Minute. Chrome nimmt sich bei MP4 unter Windows 0,75 (gemessen), deshalb zählt zusätzlich die Größe. */
export const AUDIO_BITS = 32_000;
/** Etwas unter der Grenze des Servers: Das letzte Stück kommt erst beim Beenden dazu */
export const AUDIO_STOP_BYTES = AUDIO_MAX_BYTES - 300 * 1024;

/**
 * Womit aufgenommen wird: MP4 mit AAC läuft überall. Kann der Browser das nicht (Firefox), dann WebM mit Opus; das spielt Safari seit 17.4
 * ab. „audio/mp4“ ohne Zusatz steht zuletzt, dahinter steckt in Chrome manchmal Opus.
 */
const TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'];
export const recordingType = (supported: (type: string) => boolean): string | null => TYPES.find(supported) ?? null;

/** Gespeichert wird die Dateiart ohne den Zusatz: Nur so erlaubt sie der Datei-Speicher (0026) */
export function recordedFile(data: ArrayBuffer, recorded: string): PreparedFile {
  return recorded.includes('webm') ? { data, type: 'audio/webm', ext: 'webm' } : { data, type: 'audio/mp4', ext: 'm4a' };
}

/** 83 → „1:23“ */
export const clock = (seconds: number): string => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

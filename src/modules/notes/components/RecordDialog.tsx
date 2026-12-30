import { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Square } from 'lucide-react';
import { AppError, reportError } from '@/shared/errors/errors';
import type { PreparedFile } from '@/shared/files/types';
import { useDraftPreview } from '@/shared/files/useImage';
import { t, type TextKey } from '@/shared/i18n';
import { useLeaveUnsaved, useUnsaved } from '@/shared/lib/unsaved';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/shared/ui/dialog';
import { showError } from '../data/hooks';
import { AUDIO_BITS, AUDIO_MAX_SECONDS, AUDIO_STOP_BYTES, clock, recordedFile, recordingType } from '../data/recording';
import { Player, stopPlaying } from './AudioPlayer';

/** In der App aufnehmen, anhören, einfügen. Wer schließt, ohne einzufügen, wird gefragt. */
export function RecordDialog({ open, onInsert, onClose }: { open: boolean; onInsert: (file: PreparedFile, seconds: number) => Promise<void>; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent onCloseAutoFocus={(e) => e.preventDefault()}>
        <Recorder onInsert={onInsert} />
      </DialogContent>
    </Dialog>
  );
}

type Phase = 'idle' | 'opening' | 'recording' | 'paused' | 'done';

function Recorder({ onInsert }: { onInsert: (file: PreparedFile, seconds: number) => Promise<void> }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [seconds, setSeconds] = useState(0);
  const [problem, setProblem] = useState<TextKey | null>(null);
  const [result, setResult] = useState<PreparedFile | null>(null);
  const [full, setFull] = useState(false);
  const [saving, setSaving] = useState(false);
  const url = useDraftPreview(result?.data ?? null, result?.type ?? null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const lock = useRef<WakeLockSentinel | null>(null);
  const gone = useRef(false);
  /** Vergangene Zeit ohne die Pausen */
  const time = useRef({ before: 0, since: 0 });
  const elapsed = () => (time.current.before + (time.current.since ? performance.now() - time.current.since : 0)) / 1000;
  useUnsaved(false, !saving && (phase === 'recording' || phase === 'paused' || phase === 'done'));

  const leave = useLeaveUnsaved();

  /** Mikrofon aus: Sonst bliebe der Punkt „Mikrofon aktiv“ am Handy stehen */
  function release() {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    void lock.current?.release().catch(() => undefined);
    lock.current = null;
  }

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      if (recorder.current && recorder.current.state !== 'inactive') recorder.current.stop();
      release();
    };
  }, []);

  // Uhr und Höchstdauer
  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = window.setInterval(() => {
      setSeconds(elapsed());
      if (elapsed() >= AUDIO_MAX_SECONDS) finish(true);
    }, 200);
    return () => window.clearInterval(timer);
  }, [phase]);

  async function start() {
    // Sonst käme sie mit auf die Aufnahme
    stopPlaying();
    setProblem(null);
    setResult(null);
    setFull(false);
    setSeconds(0);
    time.current = { before: 0, since: 0 };
    const type = typeof MediaRecorder === 'undefined' || !navigator.mediaDevices ? null : recordingType((x) => MediaRecorder.isTypeSupported(x));
    if (!type) return setProblem('notes.audio.unsupported');
    setPhase('opening');
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (gone.current) return mic.getTracks().forEach((track) => track.stop());
      stream.current = mic;
      const parts: Blob[] = [];
      let size = 0;
      const r = new MediaRecorder(mic, { mimeType: type, audioBitsPerSecond: AUDIO_BITS });
      recorder.current = r;
      r.ondataavailable = (event) => {
        parts.push(event.data);
        size += event.data.size;
        if (size > AUDIO_STOP_BYTES) finish(true);
      };
      // Auch wenn das System die Aufnahme beendet (Anruf, Bildschirm gesperrt): Was da ist, bleibt
      r.onstop = () => {
        const length = elapsed();
        release();
        if (gone.current) return;
        void new Blob(parts).arrayBuffer().then((data) => {
          if (gone.current) return;
          if (!data.byteLength) {
            setPhase('idle');
            return setProblem('notes.audio.empty');
          }
          setSeconds(Math.min(length, AUDIO_MAX_SECONDS));
          setResult(recordedFile(data, r.mimeType || type));
          setPhase('done');
        });
      };
      r.start(2000);
      time.current = { before: 0, since: performance.now() };
      setPhase('recording');
      // Der Bildschirm bleibt an, sonst endet die Aufnahme mitten im Satz
      lock.current = await (navigator.wakeLock?.request('screen').catch(() => null) ?? null);
      if (gone.current || r.state === 'inactive') release();
    } catch (error) {
      release();
      if (gone.current) return;
      setPhase('idle');
      const name = error instanceof DOMException ? error.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') return setProblem('notes.audio.denied');
      if (name === 'NotFoundError') return setProblem('notes.audio.noMic');
      reportError(error, 'Aufnahme starten');
      setProblem('notes.audio.unsupported');
    }
  }

  function halt() {
    time.current = { before: elapsed() * 1000, since: 0 };
    setSeconds(elapsed());
  }
  function pause() {
    recorder.current?.pause();
    halt();
    setPhase('paused');
  }
  function resume() {
    recorder.current?.resume();
    time.current.since = performance.now();
    setPhase('recording');
  }
  function finish(limit = false) {
    if (!recorder.current || recorder.current.state === 'inactive') return;
    halt();
    if (limit) setFull(true);
    recorder.current.stop();
  }

  async function insert() {
    if (!result || saving) return;
    setSaving(true);
    try {
      await onInsert(result, seconds);
    } catch (error) {
      showError(error instanceof AppError ? error : new AppError('files.unsupported', { cause: error }), 'Aufnahme einfügen');
      setSaving(false);
    }
  }

  const running = phase === 'recording' || phase === 'paused';
  return (
    <div className="flex flex-col gap-5">
      <DialogTitle>{t('notes.audio.record')}</DialogTitle>
      <DialogDescription className="text-[15px] text-muted-foreground">{t('notes.audio.intro', { minutes: AUDIO_MAX_SECONDS / 60 })}</DialogDescription>

      {phase === 'done' ? (
        <>
          <Player url={url} seconds={seconds} />
          {full ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t('notes.audio.full')}
            </p>
          ) : null}
        </>
      ) : (
        <div className="flex flex-col items-center gap-1 py-2">
          <p className="text-4xl font-semibold tabular-nums">{clock(seconds)}</p>
          <p role="status" className="flex min-h-6 items-center gap-2 text-[15px] text-muted-foreground">
            {phase === 'recording' ? <span aria-hidden className="size-2.5 rounded-full bg-destructive motion-safe:animate-pulse" /> : null}
            {phase === 'opening' ? t('notes.audio.waiting') : phase === 'recording' ? t('notes.audio.running') : phase === 'paused' ? t('notes.audio.paused') : null}
          </p>
        </div>
      )}

      {problem ? (
        <p role="alert" className="text-sm font-medium text-destructive">
          {t(problem)}
        </p>
      ) : null}

      {running ? (
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="outline" className="h-auto min-h-12 whitespace-normal" onClick={phase === 'paused' ? resume : pause}>
            {phase === 'paused' ? <Mic aria-hidden /> : <Pause aria-hidden />}
            {t(phase === 'paused' ? 'notes.audio.resume' : 'notes.audio.pause')}
          </Button>
          <Button type="button" className="min-h-12" onClick={() => finish()}>
            <Square aria-hidden />
            {t('notes.audio.stop')}
          </Button>
        </div>
      ) : phase === 'done' ? (
        <div className="grid grid-cols-2 gap-3">
          <Button type="button" variant="outline" className="h-auto min-h-12 whitespace-normal" disabled={saving} onClick={() => leave(() => void start())}>
            {t('notes.audio.again')}
          </Button>
          <Button type="button" className="min-h-12" disabled={saving} onClick={() => void insert()}>
            {t('notes.audio.insert')}
          </Button>
        </div>
      ) : (
        <Button type="button" className="min-h-12" disabled={phase === 'opening'} onClick={() => void start()}>
          <Mic aria-hidden />
          {t('notes.audio.start')}
        </Button>
      )}
    </div>
  );
}

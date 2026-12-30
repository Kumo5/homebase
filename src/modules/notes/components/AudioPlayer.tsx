import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LoaderCircle, Pause, Play } from 'lucide-react';
import { reportError } from '@/shared/errors/errors';
import { useImage } from '@/shared/files/useImage';
import { t } from '@/shared/i18n';
import { useData } from '@/shared/sync/DataProvider';
import { audioSeconds } from '../data/photoText';
import { clock } from '../data/recording';

/** Es spielt immer nur eine Aufnahme */
let playing: HTMLAudioElement | null = null;
export const stopPlaying = () => playing?.pause();

/** Aufnahme in einer Notiz. Geladen wird sie erst beim ersten Abspielen und bleibt dann auf dem Gerät. */
export function NoteAudio({ path, alt, children }: { path: string; alt: string; children?: ReactNode }) {
  const { db, files } = useData();
  const url = useImage(path, true);
  const load = async () => {
    await files.ensureLocal(path, { retry: true });
    return Boolean(await db._files.get(path));
  };
  return (
    <Player url={url} seconds={audioSeconds(alt)} load={load}>
      {children}
    </Player>
  );
}

/** `load` holt die Datei, solange `url` fehlt; false = gerade nicht zu haben */
export function Player({ url, seconds, load, children }: { url: string | null; seconds: number; load?: () => Promise<boolean>; children?: ReactNode }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [at, setAt] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  /** Gerade geladen: Sobald die Adresse da ist, geht es los */
  const wanted = useRef(false);
  /** Aufnahmen als WebM nennen ihre Länge nicht. Einmal ans Ende gesprungen, kennt der Browser sie, und Springen klappt. */
  const measuring = useRef(false);
  const goOn = useRef(false);
  const total = Math.max(1, seconds);

  async function play() {
    const element = audio.current;
    if (!element) return;
    setProblem(null);
    if (playing !== element) playing?.pause();
    playing = element;
    goOn.current = true;
    if (measuring.current) return;
    try {
      await element.play();
    } catch (error) {
      setState('idle');
      const name = error instanceof DOMException ? error.name : '';
      // NotAllowedError: Nach dem Laden zählt der Tipp in Safari manchmal nicht mehr, der nächste startet sofort
      if (name === 'AbortError' || name === 'NotAllowedError') return;
      reportError(error, 'Aufnahme abspielen');
      setProblem(t('notes.audio.failed'));
    }
  }

  function measured(element: HTMLAudioElement) {
    measuring.current = false;
    element.currentTime = 0;
    if (goOn.current) void play();
  }

  async function toggle() {
    if (state === 'loading') return;
    if (state === 'playing') return audio.current?.pause();
    if (url) return play();
    setProblem(null);
    setState('loading');
    wanted.current = true;
    if (await load?.().catch(() => false)) return;
    wanted.current = false;
    setState('idle');
    setProblem(t('notes.audio.missing'));
  }

  // Andere Datei oder abgebaut: Der Browser meldet dann kein „angehalten“
  useEffect(
    () => () => {
      setState('idle');
      setAt(0);
    },
    [url],
  );

  useEffect(() => {
    if (!url || !wanted.current) return;
    wanted.current = false;
    setState('idle');
    void play();
  }, [url]);

  return (
    // span statt div: Beim Lesen steht das in einem Absatz
    <span className="flex flex-col gap-1 rounded-2xl border border-border bg-card px-2 py-2 text-card-foreground">
      <span className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void toggle()}
          aria-label={t(state === 'loading' ? 'notes.audio.loading' : state === 'playing' ? 'notes.audio.playPause' : 'notes.audio.play')}
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {state === 'loading' ? <LoaderCircle aria-hidden className="size-5 animate-spin" /> : state === 'playing' ? <Pause aria-hidden className="size-5" /> : <Play aria-hidden className="size-5 translate-x-px" />}
        </button>
        <input
          type="range"
          min={0}
          max={total}
          step={0.1}
          value={Math.min(at, total)}
          disabled={!url}
          aria-label={t('notes.audio.position')}
          aria-valuetext={clock(at)}
          onChange={(e) => {
            const next = Number(e.target.value);
            setAt(next);
            if (audio.current) audio.current.currentTime = next;
          }}
          className="h-11 min-w-0 flex-1 cursor-pointer accent-primary disabled:cursor-default"
        />
        <span className="shrink-0 pr-2 text-sm text-muted-foreground tabular-nums">
          {state === 'playing' || at > 0 ? `${clock(at)} / ` : null}
          {clock(total)}
        </span>
      </span>
      {children}
      {problem ? (
        <span role="alert" className="block px-2 pb-1 text-sm text-muted-foreground">
          {problem}
        </span>
      ) : null}
      {url ? (
        <audio
          ref={audio}
          src={url}
          preload="metadata"
          onLoadedMetadata={(e) => {
            if (e.currentTarget.duration !== Infinity) return;
            measuring.current = true;
            goOn.current = !e.currentTarget.paused;
            const element = e.currentTarget;
            element.currentTime = 1e7;
            // Manche Safari-Versionen melden den Sprung ans Ende bei WebM nie: dann ohne Länge abspielen statt gar nicht
            setTimeout(() => measuring.current && audio.current === element && measured(element), 1500);
          }}
          onTimeUpdate={(e) => {
            if (!measuring.current) return setAt(e.currentTarget.currentTime);
            measured(e.currentTarget);
          }}
          onPlay={() => setState('playing')}
          onPause={() => setState('idle')}
          onEnded={() => {
            setState('idle');
            if (!measuring.current) setAt(0);
          }}
        />
      ) : null}
    </span>
  );
}

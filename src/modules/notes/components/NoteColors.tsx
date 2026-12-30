import { useEffect, useRef, useState } from 'react';
import { Ban, Check, Palette } from 'lucide-react';
import { t, type TextKey } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { NOTE_COLORS, rawColor, recentColors, rememberColor, type NoteColorName } from '../data/colors';

const NAMES = Object.keys(NOTE_COLORS) as NoteColorName[];

export const colorName = (color: string): string => (Object.hasOwn(NOTE_COLORS, color) ? t(`notes.color.${color}` as TextKey) : t('notes.color.own'));

/** Punkt in der Farbe der Notiz, der Name wird vorgelesen */
export function NoteDot({ color }: { color: string | null | undefined }) {
  const raw = rawColor(color);
  if (!raw) return null;
  return (
    <>
      <span aria-hidden className="size-3 shrink-0 rounded-full border border-input" style={{ backgroundColor: raw }} />
      <span className="sr-only">{t('notes.color.is', { color: colorName(color!) })}</span>
    </>
  );
}

const round = 'relative flex size-11 items-center justify-center rounded-full border-2 transition-colors focus-within:ring-3 focus-within:ring-ring/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none';
const spot = 'flex size-7 items-center justify-center rounded-full border border-input';

/** Keine, sechs feste und eigene Farben. Der Farbkreis kommt vom Browser. */
export function NoteColors({ labelId, value, onChange }: { labelId: string; value: string | null; onChange: (color: string | null) => void }) {
  const [recent, setRecent] = useState(recentColors);
  const own = value && !Object.hasOwn(NOTE_COLORS, value) ? value : null;
  // Die eigene Farbe der Notiz steht immer da, auch wenn jemand anders sie gewählt hat
  const others = own && !recent.includes(own) ? [own, ...recent] : recent;

  const swatch = (color: string, label: string) => (
    <button key={color} type="button" aria-pressed={value === color} aria-label={label} title={label} onClick={() => onChange(color)} className={cn(round, value === color ? 'border-foreground' : 'border-transparent')}>
      <span aria-hidden className={spot} style={{ backgroundColor: rawColor(color)! }}>
        {value === color ? <Tick /> : null}
      </span>
    </button>
  );

  return (
    <div role="group" aria-labelledby={labelId} className="-mx-1 flex flex-wrap gap-1">
      <button type="button" aria-pressed={!value} aria-label={t('notes.color.none')} title={t('notes.color.none')} onClick={() => onChange(null)} className={cn(round, value ? 'border-transparent' : 'border-foreground')}>
        <Ban aria-hidden className="size-6 text-muted-foreground" />
      </button>
      {NAMES.map((name) => swatch(name, colorName(name)))}
      {others.map((color) => swatch(color, t('notes.color.recent', { color })))}
      <OwnColor
        start={own ?? recent[0] ?? NOTE_COLORS.blau}
        onChoose={(color) => {
          setRecent(rememberColor(color));
          onChange(color);
        }}
      />
      <p className="w-full px-1 text-sm text-muted-foreground">{t('notes.color.hint')}</p>
    </div>
  );
}

/** Weiß mit dunklem Rand: auf jeder Farbe zu sehen */
const Tick = () => (
  <span className="flex size-4 items-center justify-center rounded-full bg-card text-foreground">
    <Check className="size-3" strokeWidth={3} />
  </span>
);

/** Während man im Farbkreis zieht, wird noch nichts gespeichert, erst die fertige Wahl zählt */
function OwnColor({ start, onChoose }: { start: string; onChoose: (color: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState<string | null>(null);
  const choose = useRef(onChoose);
  choose.current = onChoose;
  const last = useRef<string | null>(null);

  useEffect(() => {
    const field = input.current!;
    // „change“ kommt erst, wenn der Farbkreis zugeht. Reacts onChange käme bei jeder Bewegung.
    const settle = () => {
      const color = last.current;
      last.current = null;
      setShown(null);
      if (color) choose.current(color);
    };
    field.addEventListener('change', settle);
    field.addEventListener('blur', settle);
    return () => {
      field.removeEventListener('change', settle);
      field.removeEventListener('blur', settle);
    };
  }, []);

  return (
    <label title={t('notes.color.own')} className="relative flex h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-card px-4 text-[15px] font-medium focus-within:ring-3 focus-within:ring-ring/50 hover:bg-muted">
      {shown ? <span aria-hidden className="size-5 rounded-full border border-input" style={{ backgroundColor: shown }} /> : <Palette aria-hidden className="size-5" />}
      {t('notes.color.own')}
      <input
        ref={input}
        type="color"
        value={shown ?? start}
        onChange={(e) => {
          last.current = e.target.value.toLowerCase();
          setShown(last.current);
        }}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </label>
  );
}

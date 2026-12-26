import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Camera, ImageIcon, ImageOff, Trash2 } from 'lucide-react';
import { reportError, toUserMessage } from '@/shared/errors/errors';
import { t } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { Button } from '@/shared/ui/button';
import { prepareImage } from './resizeImage';
import type { ImageDraft } from './types';
import { useDraftPreview, useImage } from './useImage';

/**
 * Bildauswahl in einem Dialog: Vorschau, „Foto aufnehmen“, „Aus Galerie wählen“, „Bild entfernen“.
 * Nichts wird sofort gespeichert: Die Auswahl kommt als ImageDraft zurück und wird erst mit „Speichern“
 * ausgeführt (applyImageDraft). `fallback` erscheint, solange kein Bild da ist (z. B. das Kategorie-Symbol).
 */
export function ImagePicker({
  id,
  currentPath,
  draft,
  onChange,
  fallback,
  hint,
}: {
  id: string;
  currentPath: string | null;
  draft: ImageDraft;
  onChange: (draft: ImageDraft) => void;
  fallback?: ReactNode;
  hint?: string;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  // Das gewählte Foto ist noch in Arbeit
  useUnsaved(false, busy);
  const [error, setError] = useState<string | null>(null);
  const currentUrl = useImage(draft.kind === 'keep' ? currentPath : null);
  const draftUrl = useDraftPreview(
    draft.kind === 'new' ? draft.image.data : null,
    draft.kind === 'new' ? draft.image.type : null,
  );
  const shown = draft.kind === 'new' ? draftUrl : draft.kind === 'keep' ? currentUrl : null;
  const hasImage = draft.kind === 'new' || (draft.kind === 'keep' && Boolean(currentPath));

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // dieselbe Datei soll erneut wählbar sein
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      onChange({ kind: 'new', image: await prepareImage(file) });
    } catch (e) {
      reportError(e, 'Bild vorbereiten');
      setError(toUserMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}>
      <legend className="pb-2 text-[15px] font-medium">{t('files.image')}</legend>
      <div className="flex items-start gap-4">
        <div
          className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted text-muted-foreground"
          aria-busy={busy}
        >
          {shown ? (
            <img src={shown} alt={t('files.preview')} className="size-full object-cover" />
          ) : hasImage ? (
            <ImageIcon aria-hidden className="size-6" />
          ) : (
            (fallback ?? <ImageOff aria-hidden className="size-6" />)
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => cameraRef.current?.click()} className="justify-start">
            <Camera aria-hidden />
            {t('files.take')}
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => galleryRef.current?.click()} className="justify-start">
            <ImageIcon aria-hidden />
            {t('files.choose')}
          </Button>
          {hasImage ? (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              className="justify-start text-destructive"
              onClick={() => onChange(currentPath ? { kind: 'remove' } : { kind: 'keep' })}
            >
              <Trash2 aria-hidden />
              {t('files.remove')}
            </Button>
          ) : null}
        </div>
      </div>
      {busy ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('files.preparing')}
        </p>
      ) : null}
      {draft.kind === 'remove' ? <p className="text-sm text-muted-foreground">{t('files.keepRemoved')}</p> : null}
      {draft.kind === 'keep' && currentPath && !currentUrl ? (
        <p className="text-sm text-muted-foreground">{t('files.notLoaded')}</p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {/* capture: am Handy öffnet sich direkt die Kamera (Rückseite); am PC normale Dateiauswahl */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void onFile(e)}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void onFile(e)}
      />
    </fieldset>
  );
}

import { useImperativeHandle, useLayoutEffect, useRef, type ChangeEvent, type Ref } from 'react';
import type { PreparedFile } from '@/shared/files/types';
import { selectClass } from '@/shared/catalog/ItemFields';
import { t } from '@/shared/i18n';
import { cn } from '@/shared/lib/utils';
import { applyFormat, continueList, type Edit, type Format } from '../data/markdown';
import { NOTE_BODY_MAX } from '../data/tables';
import { FormatBar } from './FormatBar';

export type BodyFieldProps = {
  id: string;
  labelId: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus: boolean;
  /** legt ein Foto, eine Zeichnung oder eine Aufnahme auf dem Gerät ab und nennt den Pfad (nur im gestalteten Textfeld) */
  onStore: (file: PreparedFile) => Promise<string>;
  /** Läuft, bis die gewählten Fotos im Text stehen; so lange warten „Fertig“, Umstellen und Löschen */
  onPreparing: (work: Promise<void>) => void;
  /** Der Editor war schon zu, als das Foto fertig war */
  onLatePhoto: (path: string, alt: string) => void;
  /** Fokus von außen (Eingabetaste im Titel) */
  ref?: Ref<{ focus: () => void }>;
};

/** Einfaches Textfeld mit sichtbaren Markdown-Zeichen, für Notizen mit fremden Bildern oder Fußnoten */
export function PlainTextField({ id, value, onChange, autoFocus, ref }: BodyFieldProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  /** Auswahl, die nach dem nächsten Zeichnen gelten soll */
  const selection = useRef<Edit | null>(null);
  useImperativeHandle(ref, () => ({ focus: () => area.current?.focus() }), []);

  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    // Wächst mit dem Text; wo der Browser das selbst kann, übernimmt er es (field-sizing)
    if (!CSS.supports('field-sizing', 'content')) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight + 2}px`;
    }
    if (selection.current) {
      el.setSelectionRange(selection.current.start, selection.current.end);
      selection.current = null;
    }
  }, [value]);

  function apply(edit: Edit) {
    selection.current = edit;
    onChange(edit.text);
  }

  function onBody(event: ChangeEvent<HTMLTextAreaElement>) {
    const { value: next, selectionStart } = event.target;
    // Genau ein Umbruch dazugekommen: Eingabetaste, also eine Liste weiterführen
    const pressedEnter = next.length === value.length + 1 && next[selectionStart - 1] === '\n';
    const edit = pressedEnter ? continueList(next, selectionStart) : null;
    if (edit) apply(edit);
    else onChange(next);
  }

  function format(kind: Format) {
    const el = area.current;
    if (!el) return;
    el.focus();
    apply(applyFormat({ text: value, start: el.selectionStart, end: el.selectionEnd }, kind));
  }

  return (
    <>
      <p className="text-sm text-muted-foreground">{t('notes.field.plainHint')}</p>
      <FormatBar onFormat={format} />
      <textarea
        id={id}
        ref={area}
        value={value}
        onChange={onBody}
        maxLength={NOTE_BODY_MAX}
        autoFocus={autoFocus}
        placeholder={t('notes.field.bodyPlaceholder')}
        className={cn(selectClass, 'field-sizing-content h-auto min-h-56 resize-none py-3 leading-relaxed')}
      />
      {value.length >= NOTE_BODY_MAX ? <TooLong /> : null}
    </>
  );
}

export function TooLong() {
  return (
    <p role="alert" className="text-sm font-medium text-destructive">
      {t('notes.save.tooLong')}
    </p>
  );
}

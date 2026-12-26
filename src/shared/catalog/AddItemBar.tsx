import { useId, useMemo, useRef, useState } from 'react';
import { Plus, Star } from 'lucide-react';
import { nameKey } from '@/shared/catalog/names';
import { parseQuickInput, type QuickInput } from '@/shared/catalog/quickInput';
import { favoriteItems, suggestItems } from '@/shared/catalog/suggest';
import type { ItemRow } from '@/shared/catalog/tables';
import { formatQuantity } from '@/shared/catalog/units';
import { t, type TextKey } from '@/shared/i18n';
import { useUnsaved } from '@/shared/lib/unsaved';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

/**
 * Eingabezeile „Artikel hinzufügen“ mit Vorschlägen beim Tippen und Favoriten darunter.
 * Enter fügt genau das Getippte hinzu (Schnelleingabe „2 kg Äpfel“). Ein Vorschlag übernimmt Menge und
 * Einheit aus dem Getippten („2 Mil“ → Vorschlag „Milch“ → 2 Milch).
 * Gemeinsam für Einkauf und Vorrat (die Texte bringt jedes Modul mit).
 */
export type AddItemTexts = {
  label: TextKey;
  placeholder: TextKey;
  submit: TextKey;
  suggestions: TextKey;
  /** mit {name} */
  newItem: TextKey;
  favorites: TextKey;
  /** mit {name} */
  favoriteAdd: TextKey;
};

export function AddItemBar({
  items,
  openItemIds,
  texts,
  accent = { text: 'text-mod-shopping', fill: 'fill-mod-shopping' },
  onAdd,
}: {
  items: readonly ItemRow[];
  texts: AddItemTexts;
  /** Farbe der Plus-/Stern-Symbole (Tailwind-Klassen aus den Modul-Tokens), Vorgabe: Einkauf */
  accent?: { text: string; fill: string };
  /** Artikel, die schon offen auf der Liste stehen (erscheinen nicht als Favorit zum Antippen) */
  openItemIds: ReadonlySet<string>;
  /** Darf werfen: dann kommt der getippte Text zurück ins Feld */
  onAdd: (input: QuickInput) => Promise<void>;
}) {
  const [text, setText] = useState('');
  // Nur in einem Blatt („Neu“ auf der Startseite), auf einer Seite ohne Wirkung
  useUnsaved(text.trim());
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const suggestionsId = useId();

  const parsed = useMemo(() => parseQuickInput(text), [text]);
  const suggestions = useMemo(() => suggestItems(items, parsed.name), [items, parsed.name]);
  const favorites = useMemo(() => favoriteItems(items).filter((i) => !openItemIds.has(i.id)), [items, openItemIds]);
  const exactMatch = suggestions.some((s) => nameKey(s.name) === nameKey(parsed.name));
  const amount = formatQuantity(parsed.quantity, parsed.unit);

  /** Feld sofort leeren (wer schnell weitertippt, verliert nichts); bei einem Fehler kommt der Text zurück. */
  async function add(input: QuickInput) {
    if (!input.name) return;
    const typed = text;
    setText('');
    inputRef.current?.focus();
    try {
      await onAdd(input);
    } catch {
      setText((current) => current || typed); // die Meldung zeigt onAdd selbst
    }
  }

  const showSuggestions = parsed.name.length > 0;

  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void add(parsed);
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          {t(texts.label)}
        </label>
        <Input
          ref={inputRef}
          id={inputId}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t(texts.placeholder)}
          autoComplete="off"
          enterKeyHint="done"
          maxLength={120}
          aria-controls={showSuggestions ? suggestionsId : undefined}
          className="h-12 rounded-xl text-base"
        />
        <Button type="submit" size="icon-lg" disabled={!parsed.name} aria-label={t(texts.submit)}>
          <Plus />
        </Button>
      </form>

      {showSuggestions ? (
        <ul
          id={suggestionsId}
          aria-label={t(texts.suggestions)}
          className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card"
        >
          {suggestions.map((item) => (
            <li key={item.id}>
              <SuggestionButton
                accent={accent}
                label={item.name}
                amount={amount}
                favorite={item.is_favorite}
                onClick={() => void add({ name: item.name, quantity: parsed.quantity, unit: parsed.unit, urgent: parsed.urgent })}
              />
            </li>
          ))}
          {!exactMatch ? (
            <li>
              <SuggestionButton
                accent={accent}
                label={t(texts.newItem, { name: parsed.name })}
                amount={amount}
                onClick={() => void add(parsed)}
                isNew
              />
            </li>
          ) : null}
        </ul>
      ) : favorites.length ? (
        <section aria-label={t(texts.favorites)} className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-semibold text-muted-foreground">{t(texts.favorites)}</h2>
          <ul className="flex flex-wrap gap-2">
            {favorites.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => void add({ name: item.name, quantity: null, unit: null })}
                  aria-label={t(texts.favoriteAdd, { name: item.name })}
                  className="inline-flex h-11 items-center gap-1.5 rounded-full border border-border bg-card px-4 text-[15px] font-medium transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <Plus aria-hidden className={`size-4 ${accent.text}`} />
                  {item.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function SuggestionButton({
  label,
  amount,
  favorite = false,
  isNew = false,
  accent,
  onClick,
}: {
  label: string;
  amount: string;
  favorite?: boolean;
  isNew?: boolean;
  accent: { text: string; fill: string };
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
    >
      {isNew ? (
        <Plus aria-hidden className={`size-4 shrink-0 ${accent.text}`} />
      ) : favorite ? (
        <Star aria-hidden className={`size-4 shrink-0 ${accent.fill} ${accent.text}`} />
      ) : (
        <span aria-hidden className="size-4 shrink-0" />
      )}
      <span className={isNew ? 'flex-1 text-muted-foreground' : 'flex-1'}>{label}</span>
      {amount ? <span className="text-sm font-medium text-muted-foreground tabular-nums">{amount}</span> : null}
    </button>
  );
}

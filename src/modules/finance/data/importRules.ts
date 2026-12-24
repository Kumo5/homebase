import { nameKey } from '@/shared/catalog/names';
import { text, textOrNull } from '@/shared/import/read';
import { Blocked, type ImportRules } from '@/shared/import/types';
import { containsIban } from './iban';
import { FINANCE_CATEGORY_MAX, FINANCE_NOTES_MAX, FINANCE_TITLE_MAX } from './tables';

export const importRules: ImportRules = {
  finance_entries: {
    area: 'module.finance',
    one: 'import.table.finance',
    many: 'import.table.finances',
    read: (row) => {
      if ([row.title, row.category, row.notes].some((v) => typeof v === 'string' && containsIban(v))) throw new Blocked('iban');
      return {
        kind: row.kind,
        title: text(row.title, FINANCE_TITLE_MAX),
        category: textOrNull(row.category, FINANCE_CATEGORY_MAX),
        // Ob die Stufen stimmen, prüft das Schema; Unbekanntes darin lehnt es ab
        steps: row.steps,
        once_on: row.once_on ?? null,
        ends_on: row.ends_on ?? null,
        cancel_by: row.cancel_by ?? null,
        notes: textOrNull(row.notes, FINANCE_NOTES_MAX),
        visibility: row.visibility,
        moved_to_private: false,
      };
    },
    // Gleicher Name im selben Topf: steht vermutlich schon da
    alike: (row) => `${row.kind}|${row.visibility}|${row.once_on ?? ''}|${nameKey(String(row.title))}`,
  },
};

import type { ModuleAccent } from './types';

/**
 * Fertige Tailwind-Klassen je Akzentfarbe. Tailwind braucht die Klassennamen vollständig im Code,
 * deshalb hier ausgeschrieben statt zusammengesetzt.
 */
export const accentClasses: Record<ModuleAccent, { text: string; soft: string; solid: string; /** gefundenes Wort in der Suche */ mark: string }> = {
  default: { text: 'text-mod-default', soft: 'bg-mod-default/12', solid: 'bg-mod-default text-on-accent', mark: 'bg-mod-default/25' },
  shopping: { text: 'text-mod-shopping', soft: 'bg-mod-shopping/12', solid: 'bg-mod-shopping text-on-accent', mark: 'bg-mod-shopping/25' },
  pantry: { text: 'text-mod-pantry', soft: 'bg-mod-pantry/12', solid: 'bg-mod-pantry text-on-accent', mark: 'bg-mod-pantry/25' },
  tasks: { text: 'text-mod-tasks', soft: 'bg-mod-tasks/12', solid: 'bg-mod-tasks text-on-accent', mark: 'bg-mod-tasks/25' },
  cleaning: { text: 'text-mod-cleaning', soft: 'bg-mod-cleaning/12', solid: 'bg-mod-cleaning text-on-accent', mark: 'bg-mod-cleaning/25' },
  calendar: { text: 'text-mod-calendar', soft: 'bg-mod-calendar/12', solid: 'bg-mod-calendar text-on-accent', mark: 'bg-mod-calendar/25' },
  finance: { text: 'text-mod-finance', soft: 'bg-mod-finance/12', solid: 'bg-mod-finance text-on-accent', mark: 'bg-mod-finance/25' },
  notes: { text: 'text-mod-notes', soft: 'bg-mod-notes/12', solid: 'bg-mod-notes text-on-accent', mark: 'bg-mod-notes/25' },
  recipes: { text: 'text-mod-recipes', soft: 'bg-mod-recipes/12', solid: 'bg-mod-recipes text-on-accent', mark: 'bg-mod-recipes/25' },
  contracts: { text: 'text-mod-contracts', soft: 'bg-mod-contracts/12', solid: 'bg-mod-contracts text-on-accent', mark: 'bg-mod-contracts/25' },
  documents: { text: 'text-mod-documents', soft: 'bg-mod-documents/12', solid: 'bg-mod-documents text-on-accent', mark: 'bg-mod-documents/25' },
};

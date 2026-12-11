import type { ModuleAccent } from './types';

/**
 * Fertige Tailwind-Klassen je Akzentfarbe. Tailwind braucht die Klassennamen vollständig im Code,
 * deshalb hier ausgeschrieben statt zusammengesetzt.
 */
export const accentClasses: Record<ModuleAccent, { text: string; soft: string; solid: string }> = {
  default: { text: 'text-mod-default', soft: 'bg-mod-default/12', solid: 'bg-mod-default text-on-accent' },
  shopping: { text: 'text-mod-shopping', soft: 'bg-mod-shopping/12', solid: 'bg-mod-shopping text-on-accent' },
  pantry: { text: 'text-mod-pantry', soft: 'bg-mod-pantry/12', solid: 'bg-mod-pantry text-on-accent' },
  tasks: { text: 'text-mod-tasks', soft: 'bg-mod-tasks/12', solid: 'bg-mod-tasks text-on-accent' },
  calendar: { text: 'text-mod-calendar', soft: 'bg-mod-calendar/12', solid: 'bg-mod-calendar text-on-accent' },
  finance: { text: 'text-mod-finance', soft: 'bg-mod-finance/12', solid: 'bg-mod-finance text-on-accent' },
  notes: { text: 'text-mod-notes', soft: 'bg-mod-notes/12', solid: 'bg-mod-notes text-on-accent' },
  recipes: { text: 'text-mod-recipes', soft: 'bg-mod-recipes/12', solid: 'bg-mod-recipes text-on-accent' },
  contracts: { text: 'text-mod-contracts', soft: 'bg-mod-contracts/12', solid: 'bg-mod-contracts text-on-accent' },
  documents: { text: 'text-mod-documents', soft: 'bg-mod-documents/12', solid: 'bg-mod-documents text-on-accent' },
};

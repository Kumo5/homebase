import type { Kind } from '../data/finance';
import type { FinanceRow } from '../data/tables';

/** Die Reiter: Einnahmen, Fixkosten, Budgets, Einmalig, Kündigungsfristen */
export const VIEWS = ['income', 'expense', 'budget', 'once', 'notice'] as const satisfies readonly (Kind | 'once' | 'notice')[];
export type View = (typeof VIEWS)[number];

export const viewOf = (row: Pick<FinanceRow, 'kind' | 'once_on'>): View => (row.once_on ? 'once' : row.kind);

import type { Kind } from '../data/finance';
import type { FinanceRow } from '../data/tables';

/** Die vier Listen: Einnahmen, Fixkosten, Budgets, Einmaliges */
export type View = Kind | 'once';

export const viewOf = (row: Pick<FinanceRow, 'kind' | 'once_on'>): View => (row.once_on ? 'once' : row.kind);

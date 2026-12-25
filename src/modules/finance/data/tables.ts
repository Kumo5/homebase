import { z } from 'zod';
import { isDayBetween } from '@/shared/lib/days';
import type { SyncRow, SyncTableConfig } from '@/shared/sync/types';

/** Tabelle des Finanzplaners (Migration 0021_finanzen). Die Regeln hier sind dieselben wie in der Datenbank. */

export const FINANCE_TITLE_MAX = 120;
export const FINANCE_CATEGORY_MAX = 40;
export const FINANCE_NOTES_MAX = 2000;
export const MAX_CENTS = 999_999_999;
export const MAX_STEPS = 120;
/** Rhythmus in Monaten */
export const RHYTHMS = [1, 3, 6, 12] as const;
export type Rhythm = (typeof RHYTHMS)[number];

const isMoneyDay = (value: unknown): value is string => isDayBetween(value, '1900-01-01', '2199-12-31');
/** Erster Tag eines Monats */
export const isMonth = (value: unknown): value is string => isMoneyDay(value) && value.endsWith('-01');

const maxChars = (max: number) => (value: string) => [...value].length <= max;
const timestamp = z.string().min(1);

const stepSchema = z.strictObject({
  /** Monat, ab dem das gilt (immer der Erste) */
  from: z.string().refine(isMonth),
  cents: z.number().int().min(0).max(MAX_CENTS),
  /** alle 1, 3, 6 oder 12 Monate */
  every: z.literal(RHYTHMS),
  /** ein Tag, an dem abgebucht wird; daraus ergeben sich die weiteren */
  due: z.string().refine(isMoneyDay).nullish(),
});
export type Step = z.infer<typeof stepSchema>;

/** „Gilt ab“: aufsteigend, je Monat höchstens eine Stufe */
export const stepsSchema = z
  .array(stepSchema)
  .min(1)
  .max(MAX_STEPS)
  .refine((steps) => steps.every((s, i) => i === 0 || s.from > steps[i - 1]!.from));

const day = z.string().refine(isMoneyDay).nullable();
const content = {
  /** `once_on` gesetzt = einmalig; `budget` = fester Betrag im Monat, wird immer voll abgezogen */
  kind: z.enum(['income', 'expense', 'budget']),
  title: z.string().min(1).refine(maxChars(FINANCE_TITLE_MAX)),
  category: z.string().min(1).refine(maxChars(FINANCE_CATEGORY_MAX)).nullable(),
  steps: stepsSchema,
  once_on: day,
  ends_on: day,
  cancel_by: day,
  notes: z.string().refine(maxChars(FINANCE_NOTES_MAX)).nullable(),
  visibility: z.enum(['household', 'private']),
  moved_to_private: z.boolean(),
  deleted_at: timestamp.nullable(),
};

const fits = (row: z.infer<z.ZodObject<typeof content>>) =>
  (!row.once_on || (row.kind !== 'budget' && !row.ends_on && !row.cancel_by)) &&
  (row.kind !== 'budget' || row.category !== null) &&
  (!row.moved_to_private || (row.visibility === 'household' && row.deleted_at !== null));

export const financeSchema = z
  .looseObject({
    id: z.uuid(),
    household_id: z.uuid(),
    created_by: z.uuid(),
    created_at: timestamp,
    updated_at: timestamp,
    server_updated_at: timestamp,
    ...content,
  })
  .refine(fits);

/** Prüfen vor dem lokalen Speichern: So bleibt nichts im Gerät hängen, was der Server ablehnen würde. */
export const financeWriteSchema = z.looseObject(content).refine(fits);

export type FinanceRow = z.infer<typeof financeSchema>;

export const financeTables: SyncTableConfig[] = [
  {
    name: 'finance_entries',
    schema: financeSchema as z.ZodType<SyncRow>,
    scope: 'household',
    indexes: ['household_id'],
    // Gäste sehen keine Finanzen (Wunsch 2026-12-24): Wird jemand Gast, verschwinden sie auch vom Gerät
    membersOnly: true,
    // Privat gestellt, aber noch nicht hochgeladen: darf kein Download zurücknehmen (docs/SYNC.md 4b)
    keepPending: (row) => row.moved_to_private === true,
  },
];

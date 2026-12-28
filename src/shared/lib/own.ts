/** Nachschlagen mit einem Namen aus den Daten: `tabelle['constructor']` fände sonst etwas, das nicht in der Tabelle steht */
export function own<T>(table: Record<string, T>, key: string | null | undefined): T | undefined {
  return key != null && Object.hasOwn(table, key) ? table[key] : undefined;
}

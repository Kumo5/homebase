import type { TextKey } from '@/shared/i18n';
import type { SyncRow } from '@/shared/sync/types';

/**
 * Import (docs/ARCHITEKTUR.md „Import“). Oberster Grundsatz: Es kommt nur etwas dazu. Vorhandene Zeilen werden nie
 * überschrieben, geändert oder gelöscht. Jeder Bereich beschreibt je Tabelle mit einer `ImportRule`, was aus einer
 * Datei übernommen wird; das Planen und Speichern ist für alle gleich (plan.ts, apply.ts).
 */

/** Eine Zeile aus der Datei. Die Datei ist fremd: Kein Feld ist geprüft, nur `id` ist sicher eine UUID. */
export type FileRow = Record<string, unknown> & { id: string };

/** Warum etwas nicht übernommen werden kann */
export type BlockReason = 'broken' | 'done' | 'moved' | 'iban';
export class Blocked extends Error {
  constructor(readonly reason: BlockReason) {
    super(reason);
  }
}

/** Was eine Regel über Datei und Ziel wissen darf */
export type ReadContext = {
  /** Haushalt, aus dem die Datei stammt */
  fileHousehold: string;
  householdId: string;
  userId: string;
  now: Date;
  rows(table: string): readonly FileRow[];
  find(table: string, id: unknown): FileRow | undefined;
  /** Mitgliedschaft aus der Datei → Mitgliedschaft derselben Person im Ziel; null = ist dort nicht dabei (oder nur Gast) */
  member(id: unknown): string | null;
};

export type SeedContext = { householdId: string; userId: string };

/** Plätze und Namen für neue Zeilen: was es im Ziel schon gibt (ohne Gelöschtes) und was gerade dazukommt */
export type PlaceContext = {
  live: readonly SyncRow[];
  file: FileRow;
  read: ReadContext;
  /** Kommt die Zeile, auf die diese Spalte zeigt, gerade erst dazu (Import oder Vorlage)? */
  isNew(column: string): boolean;
  /** Gibt es diese Zeile schon im Ziel (oder kommt sie als Vorlage mit)? */
  exists(table: string, id: string): boolean;
};

/** Fotos einer Tabelle: welche in einer Zeile stehen und wie sie in eine neue kommen */
export type PhotoRule = {
  /** Alle Fotos (Pfade) einer Zeile, aus der Datei oder von hier */
  paths(row: Record<string, unknown>): string[];
  /** Felder der neuen Zeile mit Fotos. `next` = neuer Pfad eines Fotos der Datei; null = es fehlt dort und fällt weg */
  fields(file: FileRow, next: (path: unknown) => string | null, ctx: ReadContext): Record<string, unknown>;
  /** Wohin ein neues Foto gehört */
  place(name: string, content: Record<string, unknown>, target: { householdId: string; userId: string }): string;
  /** Vorhandene Zeilen ohne Foto dürfen auf Wunsch das aus der Datei bekommen (nicht bei Notizen) */
  fillsGaps?: true;
};

export type ImportRule = {
  /** Bereich in der Vorschau (Name des Moduls) */
  area: TextKey;
  /** „Liste“ / „Listen“ */
  one: TextKey;
  many: TextKey;
  /**
   * Inhalt einer neuen Zeile, Spalte für Spalte (nie die ganze Zeile aus der Datei). Verweise (`references` der Tabelle)
   * behalten die ID aus der Datei, das Umrechnen macht der Plan; Mitglieder über `ctx.member`. Wirft `Blocked`.
   */
  read(row: FileRow, ctx: ReadContext): Record<string, unknown>;
  /** Zeile gar nicht erst anzeigen (z. B. Vergangenes) */
  skip?(row: FileRow, ctx: ReadContext): boolean;
  /** Name in der Vorschau; ohne Angabe `name` bzw. `title`. `nameOf` = Name einer anderen Zeile aus der Datei */
  title?(content: Record<string, unknown>, nameOf: (table: string, id: unknown) => string): string;
  /** Spalte, ohne deren Ziel die Zeile sinnlos ist (z. B. der Artikel). Wird bei Bedarf mit angelegt. */
  needs?: string;
  /** Spalte: Kommt die Elternzeile neu dazu, gehört diese Zeile zu ihr und wird nicht einzeln gewählt */
  follows?: string;
  /** Nur zusammen mit einer neuen Elternzeile: An Vorhandenes wird nie etwas angehängt, gezählt wird es auch nicht */
  onlyWithParent?: boolean;
  /** Feste ID im Ziel (Artikel, Mindestbestand …). `refs` = Inhalt mit schon umgerechneten Verweisen */
  fixedId?(refs: Record<string, unknown>, householdId: string): string;
  /** Feste Zeile, die es in jedem Haushalt gibt („Sonstiges“, „Normal“): nie doppelt, auch umbenannt nicht */
  fixedRow?(householdId: string): string;
  /** Gleicher Schlüssel = dasselbe Ding: Das Vorhandene wird benutzt und bleibt, wie es ist */
  sameName?(row: Record<string, unknown>): string;
  /** Vermutlich doppelt: wird gezeigt, aber nicht angekreuzt. null = nicht vergleichen */
  alike?(row: Record<string, unknown>): string | null;
  /** Gelöschtes mit fester ID lässt sich nur wiederherstellen: was dabei in der Zeile neu gesetzt wird */
  revive?(content: Record<string, unknown>): Record<string, unknown>;
  /** Letzter Schliff vor dem Speichern: Platz, freier Name. `content` hat schon die Verweise des Ziels */
  place?(content: Record<string, unknown>, ctx: PlaceContext): Record<string, unknown>;
  /** Vorlagen, die der Bereich beim ersten Öffnen anlegt. Fehlen sie noch, kommen sie mit, sonst legte er sie nie mehr an. */
  seed?(ctx: SeedContext, now: Date): SyncRow[];
  /** Stehen Fotos in der Datei, kommen sie mit neuen Zeilen mit */
  photos?: PhotoRule;
};

export type ImportRules = Record<string, ImportRule>;

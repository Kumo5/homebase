import type { ReactNode } from 'react';
import type { HomebaseDB } from '@/shared/db/database';

/**
 * Globale Suche (docs/ARCHITEKTUR.md „Globale Suche“). Jeder Bereich liefert über sein Manifest (`search`) alles, was sich
 * finden lässt; gesucht, sortiert und angezeigt wird hier gemeinsam. Nur lokal gelesen, nie gespeichert.
 */
export const SEARCH_PATH = '/suche';

export type SearchContext = {
  db: HomebaseDB;
  userId: string;
  /** nur aus diesem Haushalt lesen */
  householdId: string;
  /** Im persönlichen Haushalt liest niemand mit: Dort ist „Nur für mich“ kein Hinweis wert */
  personal: boolean;
  today: string;
};

export type SearchField = {
  text: string;
  /** steht vor dem Ausschnitt, z. B. „Notiz“ */
  label?: string;
  /** steht schon in `detail`: gefunden wird es, ein eigener Ausschnitt wäre doppelt */
  shown?: boolean;
  /** true = nur sagen, dass es hier steht, ohne den Text zu zeigen (verborgene Beträge) */
  secret?: () => boolean;
};

export type SearchEntry = {
  /** eindeutig im Bereich */
  id: string;
  title: string;
  /** Zeile darunter: Liste, Termin, Lagerort … Wird selbst nicht durchsucht, siehe `fields` */
  detail?: string;
  /** Zeile darunter, solange kein Ausschnitt gezeigt wird (Anfang einer Notiz) */
  teaser?: string;
  /** wird außer dem Titel noch durchsucht */
  fields?: SearchField[];
  /** rechts daneben: Menge oder Betrag. Beträge nur mit dem Baustein der Finanzen, der „Beträge verbergen“ beachtet */
  trailing?: ReactNode;
  /** nur für einen selbst: Schloss */
  isPrivate?: boolean;
  /** Erledigtes und Vergangenes steht hinter allem anderen */
  late?: boolean;
  /** Adresse, die es öffnet, mit Zustand für den Verlauf */
  to: string;
  state?: unknown;
};

/**
 * Alles Durchsuchbare eines Bereichs in sinnvoller Reihenfolge. Läuft in einer Live-Abfrage: nur Dexie abwarten.
 * Nie rohe Zeilen weitergeben, immer durch die Funktion des Bereichs, die Gelöschtes und fremdes Privates aussiebt.
 */
export type SearchProvider = (context: SearchContext) => Promise<SearchEntry[]>;

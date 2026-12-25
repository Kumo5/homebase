import type { ComponentType, LazyExoticComponent } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { TextKey } from '@/shared/i18n';
import type { ImportRules } from '@/shared/import/types';
import type { SearchProvider } from '@/shared/search/types';
import type { SyncTableConfig } from '@/shared/sync/types';

/** Name der Akzentfarbe aus dem Designsystem (siehe tokens.css, --mod-…) */
export type ModuleAccent =
  | 'default'
  | 'shopping'
  | 'pantry'
  | 'tasks'
  | 'calendar'
  | 'finance'
  | 'notes'
  | 'recipes'
  | 'contracts'
  | 'documents';

/**
 * Beschreibung eines Moduls (Manifest). Jedes Modul exportiert genau eines davon aus seiner index.ts.
 * Die App baut daraus Routen und Navigation (Seitenleiste, Handy-Leiste, Blatt „Alle Bereiche“).
 */
export type ModuleManifest = {
  id: string;
  title: TextKey;
  description?: TextKey;
  icon: LucideIcon;
  accent: ModuleAccent;
  /** Pfad hinter dem #, z. B. '/einkauf'. Das Dashboard hat '/'. */
  path: string;
  /**
   * 'start' = die Startseite (überall fest an erster Stelle),
   * 'primary' = steht auf dem Handy von Anfang an in der unteren Leiste (selbst änderbar, siehe layout.ts),
   * 'more' = von Anfang an nur in der Seitenleiste und Blatt „Alle Bereiche“,
   * 'home' = Einstellungen: am Handy Zahnrad auf der Startseite, auf iPad/PC fest unten in der Seitenleiste.
   */
  nav: 'start' | 'primary' | 'more' | 'home';
  /** Reihenfolge innerhalb von 'primary' bzw. 'more' (kleiner = weiter vorn) */
  order: number;
  /** Kann in den Einstellungen ausgeblendet werden? (Start und Einstellungen nicht) */
  hideable: boolean;
  /** Gäste sehen diesen Bereich gar nicht: nicht in Leisten, Kacheln und Einstellungen, auch nicht über die Adresse */
  membersOnly?: boolean;
  /** Seite, wird erst beim Öffnen geladen (Lazy Loading) */
  page: LazyExoticComponent<ComponentType>;
  /** Tabellen dieses Moduls für die Sync-Engine, in Upload-Reihenfolge (Eltern vor Kindern) */
  syncTables?: SyncTableConfig[];
  /** Was ein Import aus den Tabellen dieses Moduls übernimmt (shared/import); Tabellen ohne Regel kommen nicht mit */
  importRules?: () => Promise<ImportRules>;
  /**
   * Kachel für die Startseite (ab Phase 3c), wird erst beim Anzeigen geladen. Die Startseite zeigt die Kacheln
   * aller Bereiche, die auf diesem Gerät nicht ausgeblendet sind, in der selbst gewählten Reihenfolge (sonst nach `order`).
   * Wichtig: Eine Kachel zeigt nur, was alle im aktiven Haushalt sehen dürfen (nichts Privates).
   * Eigenes Privates („Nur für mich“) darf bei der Person selbst erscheinen, mit Schloss gekennzeichnet.
   */
  dashboardTile?: LazyExoticComponent<ComponentType>;
  /** Was die globale Suche in diesem Bereich findet (shared/search), wird erst beim Suchen geladen */
  search?: () => Promise<SearchProvider>;
  /**
   * Punkt unter „Schnell hinzufügen“ (Plus auf der Startseite), nur für Mitglieder: entweder eine einmalige Adresse, die das
   * leere Blatt des Bereichs öffnet, oder ein eigener Inhalt für das Plus-Blatt.
   */
  quickAdd?: { label: TextKey } & ({ to: string } | { title: TextKey; content: LazyExoticComponent<ComponentType> });
};

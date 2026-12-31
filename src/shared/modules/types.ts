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
  | 'cleaning'
  | 'calendar'
  | 'finance'
  | 'notes'
  | 'recipes'
  | 'contracts'
  | 'documents';

/** Größe einer Kachel im Raster: 1×1, 2×1 oder 2×2 */
export type TileSize = 'small' | 'wide' | 'large';
export type TileProps = { size: TileSize };

/** Mittel (2 × 2 Felder), Breit (4 × 2) und Groß (4 × 4); am Handy gehen Breit und Groß über die ganze Breite */
export type WidgetSize = 'widget' | 'wide' | 'large';
export type WidgetProps = { size: WidgetSize };

/** Zahl oder Punkt am Symbol (Handy und iPad). `show` = false: nichts zeigen, Hintergrundarbeit läuft weiter */
export type HomeMarkProps = { show: boolean };

/** Eine Zeile der Karte „Heute“ */
export type TodayPoint = {
  key: string;
  /** öffnet den Bereich */
  to: string;
  /** vorn und fett, z. B. „18:00“ */
  lead: string;
  text: string;
  /** ab diesem Zeitpunkt („2026-12-26T19:00“) fällt sie weg; null = den ganzen Tag */
  overAt: string | null;
  /** wird nie zugunsten von „+N weitere“ gekürzt */
  keep: boolean;
  private: boolean;
};

/** Zeigt selbst nichts, meldet nur seine Punkte; null = lädt noch */
export type TodaySourceProps = { onPoints: (points: TodayPoint[] | null) => void; /** Punkte von morgen („Heute“ in Groß) */ tomorrow?: boolean };

/**
 * Beschreibung eines Moduls (Manifest). Jedes Modul exportiert genau eines davon aus seiner index.ts.
 * Die App baut daraus Routen und Navigation (Seitenleiste, Symbole und Widgets der Startseite, Blatt „Alle Bereiche“).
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
   * 'primary' = steht von Anfang an vorn (selbst änderbar, siehe layout.ts),
   * 'more' = steht von Anfang an dahinter,
   * 'home' = Einstellungen: auf Handy und iPad Zahnrad auf der Startseite, am PC fest unten in der Seitenleiste.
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
   * Kachel für die Startseite am PC (Baustein shared/ui/home-tile.tsx), wird erst beim Anzeigen geladen. Die Startseite zeigt die Kacheln
   * aller Bereiche, die auf diesem Gerät nicht ausgeblendet sind, in der selbst gewählten Reihenfolge (sonst nach `order`).
   * Wichtig: Eine Kachel zeigt nur, was alle im aktiven Haushalt sehen dürfen (nichts Privates).
   * Eigenes Privates („Nur für mich“) darf bei der Person selbst erscheinen, mit Schloss gekennzeichnet.
   */
  dashboardTile?: LazyExoticComponent<ComponentType<TileProps>>;
  /** Größen, die die Kachel anbietet; fehlt es, gibt es sie nur klein */
  tileSizes?: readonly TileSize[];
  /** Größe, solange niemand eine gewählt hat (sonst klein) */
  tileStart?: TileSize;
  /** Zahl oder Punkt am Symbol auf der Startseite von Handy und iPad; für den Inhalt gilt dieselbe Regel wie für die Kachel */
  homeMark?: LazyExoticComponent<ComponentType<HomeMarkProps>>;
  /** Widget für die Startseite von Handy und iPad (Baustein shared/ui/home-widget.tsx); für den Inhalt gilt dieselbe Regel wie für die Kachel */
  homeWidget?: LazyExoticComponent<ComponentType<WidgetProps>>;
  /** Was dieser Bereich zur Karte „Heute“ beiträgt */
  todaySource?: LazyExoticComponent<ComponentType<TodaySourceProps>>;
  /** Was die globale Suche in diesem Bereich findet (shared/search), wird erst beim Suchen geladen */
  search?: () => Promise<SearchProvider>;
  /**
   * Punkt unter „Neu“ auf der Startseite, nur für Mitglieder: entweder eine einmalige Adresse, die das
   * leere Blatt des Bereichs öffnet, oder ein eigener Inhalt für das Blatt.
   */
  quickAdd?: { label: TextKey; /** steht nur im Blatt „Neu“, nicht unter den vier Knöpfen von „Neu“ und Suche */ onlyInSheet?: true } & ({ to: string } | { title: TextKey; content: LazyExoticComponent<ComponentType> });
};

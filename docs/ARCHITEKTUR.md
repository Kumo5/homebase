# Architektur

Stand: Phase 3a (Gerüst, Daten, Sync, Veröffentlichung und Einkauf im Kern umgesetzt). Jede Entscheidung hat eine kurze Begründung.
Wer etwas daran ändern will: erst hier begründen, dann umsetzen.

---

## 1. Überblick

```
┌───────────────────────── Browser / installierte PWA ─────────────────────────┐
│                                                                              │
│  Oberfläche (React-Seiten & Komponenten je Modul)                            │
│        │  liest/schreibt nur über                                            │
│        ▼                                                                     │
│  Modul-Datenzugriff (Repository je Modul, z. B. shoppingRepo)                │
│        │  nutzt                                                              │
│        ▼                                                                     │
│  shared/db  ── Dexie (IndexedDB): Tabellen + Outbox + Sync-Status            │
│        ▲                                                                     │
│        │  gleicht ab                                                         │
│  shared/sync ── EINE Sync-Engine für alle Tabellen                           │
│        │                                                                     │
└────────┼─────────────────────────────────────────────────────────────────────┘
         │ HTTPS (supabase-js, nur Projekt-URL + publishable key)
         ▼
   Supabase: Auth (E-Mail/Passwort) · Postgres-Schema „homebase“ mit RLS · Storage (private Buckets)
```

**Kernidee „local first“:** Die Oberfläche spricht nie direkt mit Supabase, sondern immer mit der
lokalen Datenbank (Dexie). Die Sync-Engine gleicht im Hintergrund ab. Ergebnis: Die App ist sofort
bedienbar, auch im Flugmodus. Supabase ist die Sicherung und die Verbindung zu den anderen Geräten.

Einzige Ausnahmen, die direkt mit Supabase sprechen: Login/Logout (`shared/auth`),
Meldungen aufs Gerät (`shared/push`) und Datei-Up-/Download (`shared/files`, seit Phase 3d für Bilder, siehe `SYNC.md` 7a). Seit Phase 7d hört
`shared/sync/realtime.ts` auf Realtime-Signale je Haushalt; die lösen nur einen normalen Sync-Lauf aus
(keine Daten über Realtime, `SYNC.md` 9).

---

## 2. Technik-Stack (laut Auftrag) und wofür

| Baustein | Wofür | Bemerkung |
|---|---|---|
| React + TypeScript (strict) + Vite | Oberfläche, schneller Build | `base: '/homebase/'` für GitHub Pages |
| Tailwind CSS + shadcn/ui + lucide-react | Gestaltung, fertige barrierearme Bausteine, Icons | shadcn-Komponenten liegen als Quellcode in `src/shared/ui/` |
| React Router (**HashRouter**) | Seiten-Navigation | Adressen wie `…/homebase/#/einkauf` (Entscheidung des Nutzers) |
| Dexie.js | lokale Datenbank (IndexedDB) | `useLiveQuery` aktualisiert die Oberfläche automatisch |
| vite-plugin-pwa | Manifest, Service Worker, „Neue Version“-Hinweis | Modus `prompt` (nicht still aktualisieren) |
| Supabase (supabase-js) | Auth, Postgres, RLS, Storage | Schema `homebase` |
| zod | Prüfung aller Eingaben und aller Daten, die aus Supabase kommen | Ein Schema je Tabelle, gemeinsam für Formular und Datenzugriff |
| date-fns (+ Locale de) | Datum, Wiederholungen | |
| – | Diagramme | von Hand gezeichnet, Recharts wird nicht gebraucht |
| Vitest | Tests für Sync, Rechte, Rechenlogik | dazu `fake-indexeddb` für Dexie-Tests (Rückfrage vor Installation) |
| GitHub Actions + Pages | Veröffentlichung | Phase 2 |

Bewusst **nicht** eingesetzt (einfach vor clever):
- Keine globale State-Bibliothek (Redux, Zustand): Die Daten liegen in Dexie, `useLiveQuery` reicht. Für
  kleine UI-Zustände genügt React-State bzw. ein Context.
- Keine i18n-Bibliothek: Alle Texte liegen in `src/shared/i18n/de.ts` und werden über eine kleine
  Funktion `t('einkauf.leer')` geholt. Eine zweite Sprache ist später eine zweite Datei.
- Kein React Query: Der Server wird nie direkt von der Oberfläche abgefragt.
- Kein ESLint (Phase 1a entschieden): Die strenge TypeScript-Prüfung (`npm run typecheck`, auch Teil von
  `npm run build`) fängt die wichtigsten Fehler ab; ESLint wäre für diese Projektgröße Zusatzaufwand.
- Keine Oberflächen-Tests mit jsdom/Testing Library: Getestet wird Logik (Sync, Rechte, Rechnen, Navigation).

---

## 3. Ordnerstruktur

```
einkaufsapp/                     ← lokaler Ordner = Git-Repository „homebase“
├─ CLAUDE.md                     Einstieg für jede neue Sitzung
├─ .env.example                  VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY (ohne echte Werte)
├─ docs/                         VISION, ARCHITEKTUR, DATENBANK, SYNC, DESIGN, EINRICHTUNG
├─ supabase/migrations/          0001_….sql, 0002_….sql … (nummeriert, nie nachträglich ändern)
├─ .github/workflows/deploy.yml  Veröffentlichen: Tests, Build, GitHub Pages (bei Push auf main)
├─ supabase/tests/               rechte.sql (Rechte-Tests, nimmt alles zurück)
├─ public/                       logo.svg (Quelle) + daraus erzeugte Icons (npm run icons)
├─ index.html · vite.config.ts · pwa-assets.config.ts · components.json (shadcn) · tsconfig*.json
└─ src/
   ├─ main.tsx                   Start: lädt Styles und rendert App
   ├─ app/
   │  ├─ App.tsx                 Provider, HashRouter, Routen (aus der Modul-Registry erzeugt)
   │  ├─ modules.ts              Modul-Registry: Liste aller Module (siehe Abschnitt 4)
   │  ├─ layout/                 AppShell (Haus-Symbol und Wölkchen auf Handy und iPad, Seitenleiste am PC), SideBar (Seitenleiste, wird direkt bearbeitet), AreasSheet („Alle“ am PC), Logo
   │  ├─ pages/                  404, alte Adresse `/mehr` (leitet zur Startseite), Einladung (`/einladung`, öffentlich), Beitreten (`/haushalt-beitreten`)
   │  ├─ auth/                   Seite Anmelden/Registrieren
   │  └─ dev/                    Designübersicht – nur bei `npm run dev`, nicht im Build
   ├─ shared/
   │  ├─ ui/                     shadcn/ui-Komponenten + eigene Bausteine (EmptyState, ConfirmDialog, FormField, ModuleIcon …)
   │  ├─ modules/                Manifest-Typ, Navigation aus der Registry, ausgeblendete Bereiche, eigene Anordnung (`layout.ts`), Akzent-Klassen
   │  ├─ theme/                  Hell/Dunkel (System, manuell)
   │  ├─ pwa/                    Update-Hinweis, iPhone-Installationshinweis, dauerhafter Speicher (persist)
   │  ├─ db/                     Dexie-Datenbank je Konto, Basis-Repository (createRow, updateRow, softDeleteRow)
   │  ├─ sync/                   Sync-Engine, Supabase-Transport, Auslöser, Status, DataProvider, Sync-Symbol
   │  ├─ supabase/               einziger Ort, an dem der Supabase-Client erzeugt wird
   │  ├─ auth/                   Login, Logout, Sitzung (AuthProvider), Seitenschutz (RequireAuth), Fehlermeldungen
   │  ├─ household/              Fundament-Tabellen (zod), feste IDs, Haushalt beim ersten Login,
   │  │                          mehrere Haushalte (Liste, Wechsler, Anlegen/Löschen per RPC, Aufräumen) seit 7a,
   │  │                          Einladungen, Rollen, Mitglieder (invitations.ts) seit 7b
   │  ├─ validation/             gemeinsame zod-Bausteine (Pflichtspalten, Geld, Datum)
   │  ├─ errors/                 zentrale Fehlerbehandlung, deutsche Meldungen
   │  ├─ i18n/                   de.ts + t()-Funktion, Zahl/Datum/Euro-Formatierung (de-DE)
   │  ├─ search/                 globale Suche (sammelt Suchanbieter der Module)
   │  ├─ catalog/                gemeinsame Daten: bekannte Artikel, Kategorien, Geschäfte (seit Phase 3a:
   │  │                          feste IDs, Namen/Schlüssel, Vorbelegung, Schnelleingabe, Einheiten, Vorschläge)
   │  ├─ files/                  Bilder (seit Phase 3d): Verkleinern, lokale Ablage, Hoch-/Herunterladen,
   │  │                          verzögertes Löschen, ImagePicker, ImageViewer, Thumbnail
   │  └─ lib/                    kleine Hilfsfunktionen (uuid, Zeit, Wiederholungen)
   ├─ styles/                    tokens.css (Design-Tokens als CSS-Variablen), globals.css
   └─ modules/
      ├─ dashboard/  shopping/  pantry/  tasks/  calendar/  recipes/
      ├─ finance/  contracts/  documents/  household/  notes/  settings/
      └─ <modul>/
         ├─ index.ts             Modul-Beschreibung (Manifest) – die einzige öffentliche Tür
         ├─ api.ts               Funktionen, die andere Module benutzen dürfen
         ├─ pages/               Seiten (werden per Lazy Loading geladen)
         ├─ components/          nur in diesem Modul benutzte Komponenten
         ├─ hooks/               z. B. useShoppingList(id)
         ├─ data/                Repository (Dexie-Zugriff) + Sync-Registrierung der Tabellen
         ├─ schemas.ts           zod-Schemas
         ├─ types.ts             Typen (aus den zod-Schemas abgeleitet)
         └─ *.test.ts            Tests direkt neben dem Code
```

Tests liegen neben dem Code (`outbox.test.ts` neben `outbox.ts`), damit sie beim Ändern nicht vergessen werden.

**So sieht das erste echte Modul aus (Einkauf, Phase 3a):** `src/modules/shopping/` mit `index.ts` (Manifest),
`data/tables.ts` (zod-Schemas + Sync-Anmeldung, statt eigener `schemas.ts`/`types.ts`: Typen werden direkt aus
den Schemas abgeleitet), `data/repository.ts` (alle Schreibvorgänge), `data/hooks.ts` (Lesen mit `useLiveQuery`,
immer nach aktivem Haushalt gefiltert), `data/grouping.ts` (Sortierung nach Kategorie), `components/`, `pages/`.
Seit Phase 4b gibt es `shopping/api.ts` (Listen lesen, `putOnList`, `effectiveList`, `lastUsedListId`,
`ensureShoppingBasics`) für den Vorrat und `pantry/api.ts` (`RestockSheet` zum Einbuchen) für den Einkauf.
Seit 4c zusätzlich `putOnList(…, { amount, onlyRaise })` / `undoPutOnList` (Menge setzen oder erhöhen, nie senken) und
`renameCatalogItem` (Umbenennen als Umzug, Einkaufseinträge ziehen mit). `showImageToast` liegt jetzt in
`shared/files/imageToast.ts`, weil Einkauf und Vorrat sie brauchen.

**Vorrat ab 4c:** Jeder Lagerort ist wie eine Liste (`pantry/components/LocationPicker.tsx`: Knopf + Blatt „Alle
Lagerorte“, Seitenleiste ab 1024 px). Adresse `?ort=<id>|alle|ohne`; ohne `ort` gilt der zuletzt gewählte Lagerort
dieses Geräts (`pantry/data/prefs.ts`, localStorage je Haushalt, mit der Sortierung). Gruppieren/Sortieren/Suchen in
`pantry/data/views.ts` (`groupStock` mit `sort: 'ablauf'|'name'|'kategorie'`, `summarizeLocations`). Auswahlmodus
und Teilmengen: `moveStocks`, `markUsedUpMany`, `restAfter`/`takeAmount` in `pantry/data/repository.ts`.
**Vorrat ab 4d:** Das Bearbeiten-Blatt (`pantry/components/StockEditSheet.tsx`) nutzt dieselben Bausteine wie das
Einkauf-Blatt (`shared/catalog/ItemFields.tsx`: `QuantityUnitFields` mit optionalem −/+, `CategoryField`).
Verbrauch je nach Einheit (`usageKind`): g/kg/ml/l → „Davon verbraucht“ mit Umrechnung, alle anderen → −/+ und
„Angebrochen, noch übrig ¾ · ½ · ¼“ (`quantityWithLeft`, gilt für ein Stück). Mehrzahl über `unitLabel` in
`shared/catalog/units.ts`. Weggeworfen = `markThrownAway` (`outcome`), Liste „Oft weggeworfen“ über
`?ansicht=weggeworfen` (`pages/WasteView.tsx`, `thrownAwayStats`, 90 Tage). Haltbarkeit je Artikel
(`setItemShelfLife`) → `suggestedExpiry` in `addStock`/`bookPurchases`. Gesamtbild je Lagerort über
`saveLocation` (Ordner `vorrat`, `applyImageDraft` mit `stampColumn: 'image_taken_at'`). Kachel: `tileLocations`,
Überschrift öffnet die Übersicht über das einmalige `?lagerorte=alle`.
Tests dürfen zum Aufbau ihrer Testdaten auch `data/` des anderen Moduls benutzen, der App-Code nie.
Bekannte Artikel, Kategorien und Geschäfte liegen in `src/shared/catalog/` und werden in `src/app/modules.ts`
**zwischen** Fundament und Modulen registriert (Upload-Reihenfolge: Eltern vor Kindern, geprüft von `checkUploadOrder`).

Seit Phase 3b: `shared/catalog/order.ts` (Reihenfolge per Platztausch, nur geänderte Zeilen speichern),
`shared/catalog/mergeGuard.ts` (Spiegel des Umzug-Triggers für den FakeServer der Tests), `renameItem` und
`resolveMergedItem` im Katalog-Repository. Im Einkauf: `data/merge.ts` (Einträge nach Umbenennen umhängen,
Doppel zusammenlegen, Bearbeiten speichern), `data/categories.ts` (Kategorie löschen/zurückholen).
Drag & Drop als gemeinsamer Baustein in `shared/ui/sortable.tsx` (@dnd-kit, nur am Griff, nur senkrecht,
Tastatur bleibt im eigenen Bereich).

---

## 4. Muster: ein neues Modul hinzufügen

Jedes Modul beschreibt sich selbst in `src/modules/<modul>/index.ts`:

```ts
// Typ: src/shared/modules/types.ts
export const notesModule: ModuleManifest = {
  id: 'notes',
  title: 'module.notes',         // Text-Schlüssel aus i18n/de.ts
  description: 'module.notes.description', // optional, Kurzbeschreibung
  icon: NotebookPen,             // lucide-react
  accent: 'notes',               // Akzentfarbe aus dem Designsystem (--mod-notes)
  path: '/notizen',
  nav: 'more',                   // 'primary' steht in der Standard-Reihenfolge vor 'more' ('start'/'home' nur für Start und Einstellungen)
  order: 10,                     // Reihenfolge
  hideable: true,                // in den Einstellungen ausblendbar?
  page: lazy(() => import('./pages/NotesPage')),
  syncTables: [notesTable],      // meldet Tabellen bei der Sync-Engine an (ab 1b)
  dashboardTile: lazy(() => import('./components/NotesTile')), // Kachel für die Startseite am PC (Baustein HomeTile)
  tileSizes: ['small', 'wide', 'large'], // Größen der Kachel
  homeWidget: lazy(() => import('./components/NotesWidget')), // Widget für die Startseite von Handy und iPad (Bausteine WidgetList, WidgetSections)
  // homeMark:                   // Zahl oder Punkt am Symbol am Handy (HomeMark)
  // todaySource:                // Zeilen für die Karte „Heute“ (meldet Punkte, zeigt selbst nichts)
  // kommen dazu, sobald gebraucht:
  // search: searchNotes,        // Anbieter für die globale Suche
  // notifications: dueNotes,    // Einträge für die Benachrichtigungsübersicht
};
```

**Startseite (seit 2026-12-25 zwei Fassungen, `modules/dashboard/`, Plan in VISION 6.6b bis 6.6e und 6.11):**
- **Welche Fassung?** `useIsApp()` (`shared/lib/useMediaQuery.ts`): Handy, iPad und schmale Fenster zeigen `PhoneHome`, sonst `TilesHome`. Das Gerät erkennt `shared/lib/device.ts` (mit Tests) einmal beim Start, auch ein Handy mit „Desktop-Website“;
  `markDevice()` in `main.tsx` setzt `data-touch` am `<html>` für die CSS-Varianten `app:`, `pc:` und `pc-wide:` (globals.css) und tauscht außer am Handy das Manifest gegen `manifest-frei.webmanifest` ohne
  `orientation` (erzeugt in `vite.config.ts`). Ein quer gehaltenes Handy bleibt in der Handy-Fassung, unter dem Dreh-Hinweis geht nichts verloren.
- **iPad:** dieselbe `PhoneHome` mit eigenen Feldern `pad…` (`null` = es gilt die Angabe vom Handy). Gelesen wird über `homeLayout`, geändert über `changeHome`: Die erste Änderung schreibt alle Felder (nur Mitkopiertes gilt als uralt, damit es kein zweites iPad verdrängt), danach nur noch das
  Geänderte. `PAD_RESET` lässt das iPad wieder dem Handy folgen.
- **Feste Plätze (seit 2026-12-31, Block E):** `data/places.ts` (reine Rechnung, mit Zufallstests) gilt für Handy, iPad und PC. Gespeichert ist je Spaltenzahl und Element nur `[Reihe, Spalte]` (`phoneSpots`, `padSpots`, `tileSpots`), Breite und Höhe folgen
  aus der Größe. Ohne eigene Plätze rückt alles in der Reihenfolge zusammen wie früher (`placed`); erst die erste eigene Änderung speichert Plätze. Die Reihenfolge wird immer mitgeschrieben, sie gilt für andere Spaltenzahlen und ältere App-Fassungen.
  `settle` legt ein Element genau an seinen Platz: Was im Weg ist, weicht an die nächste freie Stelle aus; was zu breit ist, um daneben zu stehen, rückt samt allem darunter tiefer. Ganz leere Reihen verschwinden.
- **Anordnen der Startseite:** `components/usePlaces.ts` (Ziehen, Größe an den Griffen, Knöpfe „Links, Hoch, Runter, Rechts“), Griffe und Rahmen in `Handles.tsx`, welche Größe beim Ziehen einrastet, rechnet `data/resize.ts` (mit Tests). Während des Ziehens bleibt die Reihenfolge im
  Dokument stehen, sonst verlöre der Finger sein Element. Die Seitenleiste behält die einfache Liste (`shared/ui/useArrange.ts`, Bedienelemente in `arranging.tsx`). Bearbeitet wird immer nur eines davon,
  weil jeder Modus ein Verlaufsschritt ist (`home-edit`, `side-edit`; ihre Blätter `home-add`, `side-add`).
- **Handy** (`PhoneHome.tsx`, Zellen `HomeCell.tsx`, Menü `HomeMenu.tsx`, Feld unten `PhoneEditPanel.tsx`): Bereiche, `search`, `today` und `add` („Neu“), 3, 4 oder 5
  je Reihe (`phoneColumns`). Größe je Element in `phoneSizes`, gelesen über `phoneSizeOf`, welche es gibt, sagt `phoneSizes(…)`. Ob „Heute“ zu sehen ist, steht in
  `phoneToday`. Langes Drücken und Ziehen stecken in `useHoldDrag.ts`: 450 ms ruhig halten öffnet das Menü (`home-menu`), Weiterziehen ersetzt es durch das Bearbeiten, mehr als 10 px
  vorher ist Scrollen; im Bearbeiten-Modus greift ein Finger nach 180 ms, die Maus und die Griffe sofort (ohne Zeitgeber, sonst bricht schnelles Ziehen ab). Jedes Symbol bleibt derselbe Link. Der Modus ist ein Verlaufsschritt (`home-edit`), seine Blätter weitere darüber.
- **PC** (`TilesHome.tsx`): Kacheln, alle über `HomeTile` oder `TileFrame`. Größen nennt das Manifest (`tileSizes`, Start `tileStart`, sonst klein); die Kachel bekommt `size`. Gespeichert werden nur
  selbst gewählte (`tileSizes` in der Anordnung, gelesen über `tileSizeOf`). Datenfunktionen liefern alles, `fit` (`shared/lib/fit.ts`) kürzt.
- **„Heute“** (`Today.tsx`, `data/today.ts`): sammelt die `todaySource` der Bereiche, für Groß mit `tomorrow` auch die von morgen. Beendetes fällt minütlich weg (`overAt`, ohne Ende eine Stunde nach Beginn), gekürzt werden nur Zeilen
  ohne `keep`. Kachel `today` in `tileOrder`; ob sie zu sehen ist, steht in `tilesToday`, nie in `hiddenTiles`.
- **Widgets** (`homeWidget`, je Bereich `…Widget.tsx`): bekommen `size` (Mittel, Breit oder Groß, auf Handy und iPad dieselben). `WidgetList` misst, was ganz hineinpasst. Statt des Symbols läuft dann auch `homeMark` nicht; Hintergrundarbeit wie `useStockRepair` muss deshalb
  auch im Widget stehen.
- **Zurück auf Handy und iPad** (`shared/lib/homeEntry.ts`, mit Tests): „Start“ liegt immer unter dem Bereich im Verlauf. Öffnet man die App direkt in einem Bereich, wird er darunter gelegt; das Haus geht im Verlauf
  dorthin zurück, sodass Zurück danach die App verlässt. Sprünge von einem Bereich in den anderen ersetzen den alten.
- **Zuletzt angesehene Rezepte** (`recipes/data/recent.ts`): in `_meta` je Haushalt, also nur auf diesem Gerät; Abmelden löscht sie.

**Startseiten-Kachel (ab 3c):** Der PC zeigt die `dashboardTile` aller Bereiche, die auf diesem Gerät
nicht ausgeblendet sind, in der selbst gewählten Reihenfolge (sonst nach `order`), sonst den Leerzustand. Eine Kachel liest selbst lokal (Dexie)
und zeigt **nur, was alle im aktiven Haushalt sehen dürfen** (keine privaten Zeilen anderer zählen).
Erste Kachel: `shopping/components/ShoppingTile.tsx` (Inhalt aus `shopping/data/tile.ts`). Eine Kachel darf auf
einmalige Adressen ihres Moduls verlinken (Einkauf: `?listen=alle`, `?neu=liste`), die die Seite nach dem Öffnen
ohne neuen Verlaufsschritt wieder entfernt. Zweite Kachel: `pantry/components/PantryTile.tsx` (bis zu 5 Posten,
die abgelaufen sind oder in höchstens 3 Tagen ablaufen; Link `/vorrat?posten=<id>` öffnet den Posten).

**Gemeinsame Bausteine mehrerer Module (ab 4a):** `shared/catalog/AddItemBar.tsx` (Schnelleingabe mit Vorschlägen
und Favoriten; Texte und Akzentfarbe als Props) und `shared/ui/sortable-manager.tsx` (Verwaltungsseite mit
Reihenfolge per Griff). Einkauf und Vorrat benutzen beide; ein Modul importiert dafür nichts aus einem anderen.

**Aufgaben (ab 5a, `src/modules/tasks/`):** `/aufgaben` mit `?ansicht=heute|alle|erledigt` (ohne = heute; `demnaechst` führt zu „Alle“), einmalig
`?aufgabe=<id>` und `?neu=aufgabe` (Kachel), `?suche=<text>` (Startwert). `data/repository.ts`: anlegen, ändern (`base` = Stand beim Öffnen, Unberührtes
bleibt), privat stellen als Umzug, abhaken (feste ID aus Aufgabe + Fälligkeit; Wiederkehrendes rückt auf den nächsten Termin
nach heute). `data/due.ts`: wirksamer Termin (überspringt schon Abgehaktes, falls ein Gerät mit altem Stand die Zeile
überschrieben hat; Anzeige, Kachel und Abhaken benutzen alle ihn). `data/views.ts`: Gruppen, Kachel, Erledigt. `data/form.ts`: Formular ↔ Regel. Filter „Nur meine“ je Gerät.
**Kategorien (ab 5b):** `?ansicht=kategorien` (Verwaltung) und in „Alle“ `&kategorie=<id>|ohne` (Filter, nur benutzte Kategorien; Unbekanntes = alle).
Die alten Adressen `?ansicht=putzplan` und `?ansicht=bereiche` leiten in den Putzplan um. `data/categories.ts`: Vorlagen
(feste IDs, Gäste legen nichts an, Gelöschtes zählt als vorhanden), anlegen, sortieren, löschen. `data/due.ts` liefert Termin
**und** zuständige Person immer gemeinsam; wer etwas speichert oder abhakt, schreibt beides zusammen. Farbauswahl gemeinsam mit den
Einkaufs-Prioritäten in `shared/ui/colors.ts` und `color-picker.tsx`. Aufgaben mit einem Putzplan-Bereich stehen nur im Putzplan
(`tabOf`/`inTab` in `data/views.ts`); die Suche (`searchTab`) durchsucht den ganzen Bereich: Titel, Notiz und Name der Kategorie.
**Putzplan (eigener Bereich seit 2026-12-30, `src/modules/cleaning/`, `/putzplan`):** nur Oberfläche. Tabellen, Regeln, Blatt und Abhaken gehören weiter zu
`tasks` und kommen über `tasks/api.ts` (`useTaskEditor` für beide Seiten). `?ansicht=woche` (Vorgabe: überfällig, bis Sonntag, diese Woche erledigt), `bereiche` (je Raum,
mit Verlauf), `verwalten`; einmalig `?aufgabe=<id>`, `?neu=putzaufgabe`. Die Zahl am Symbol, Kachel, Widget, „Heute“ und die Zeile in Aufgaben → Heute zählen alle
`cleaningWeek(…).mine` (mir oder niemandem zugeteilt); Aufgaben zählen keine Putzaufgaben mit. Der Kalender blendet beide Bereiche getrennt aus.
**Wochendienst** (`tasks/data/duty.ts`, Tabelle `cleaning_duty`): Die Person der Woche ist `members[(Wochen seit starts_on) mod Anzahl]`, gewechselt wird montags; gespeichert wird sie nie,
auch nicht beim Bearbeiten oder Abhaken einer Aufgabe. Sie gilt nur für gemeinsame Putzaufgaben ohne feste Person und ohne „reihum“ (`dutyFor` in `data/views.ts`). Künftiges zeigt die Person
seiner Woche, Überfälliges die jetzige. Wer ausgetreten oder Gast ist, wird übersprungen (die nächste Person übernimmt), die Wochen der anderen bleiben. Speichern ohne geänderte Reihenfolge und Person behält
`members` und `starts_on`. Import übernimmt den Wochendienst nicht (Mitgliedschaften gehören zum alten Haushalt).
**Wiederholungen** liegen in `shared/recurrence/` (date-fns), Kalendertage in `shared/lib/days.ts` und `useToday.ts`.

**Notizen (ab 5c, `src/modules/notes/`, `/notizen`):** Adressen `?notiz=<id>` (lesen), `&modus=bearbeiten`, `&modus=neu`
(die ID steht schon fest, angelegt wird erst beim ersten Zeichen), `?stichwort=<tag>`, einmalig `?neu=notiz` (Kachel).
`data/repository.ts`: anlegen (Sichtbarkeit ist Pflicht), speichern, abhaken, anheften, Sichtbarkeit (Umzug), löschen.
`data/copies.ts`: „andere Fassung“ bei gleichzeitiger Änderung (SYNC.md 4f) und Vorgabe „Nur für mich“. `data/markdown.ts`: Häkchen im Text,
Gestaltungsknöpfe, Listen weiterführen. `data/hooks.ts`: `useNoteDraft` speichert 0,6 s nach dem Tippen, beim Verlassen und wenn die App in den
Hintergrund geht. `components/NoteBody.tsx` (react-markdown + remark-gfm) wird erst beim Öffnen einer Notiz geladen: kein HTML, keine Bilder
von fremden Servern, Verweise nur zu http(s), E-Mail und Telefon.

**Kalender (ab 6a, `src/modules/calendar/`):** `/kalender`, Agenda ab heute (92 Tage, „Spätere“/„Frühere Termine zeigen“ springen bis zum nächsten,
den es gibt), einmalig `?termin=<id>&tag=<tag der serie>` und `?neu=termin` (Kachel). `data/occurrences.ts` berechnet die Tage einer Serie, nichts davon
wird gespeichert; nur einzeln geänderte oder abgesagte Tage haben eine Zeile (feste ID aus Termin + Tag) und zählen nur, solange der Tag zum
Rhythmus passt. `data/repository.ts`: „alle“ ändern übernimmt die Änderung auch in einzeln geänderte Tage, soweit sie dort nicht abweichen; ein neuer
Rhythmus (Beginn oder Wiederholung, nicht das Ende) setzt sie zurück, die Oberfläche warnt vorher. Uhrzeiten im Code immer „SS:MM“, vom Server
kommen Sekunden mit. Der Kalender reicht bis 1900 zurück (Geburtstage), `MIN_DAY` der Aufgaben bleibt 2000.
**Ansichten (ab 6b):** `?ansicht=tag|woche|monat|jahr|agenda` und `&datum=<tag>` (fehlt = heute). Gerechnet wird in `data/periods.ts`: Zeitraum,
Blättern, Termine je Tag (`eventsByDay`) und Aufteilung der Zeitleiste (`dayLayout`: Ganztägiges und Durchlaufendes oben, Gleichzeitiges
nebeneinander). Sichtbar heißt `agenda` „Terminplan“. Ohne Ansicht in der Adresse beginnt der Kalender immer mit dem Monat; nichts davon wird gemerkt.
Einen Tag oder (aus dem Jahr) einen Monat zu öffnen ist ein eigener Schritt im Verlauf. Ein Termin, der um 0:00 Uhr
endet, steht nicht mehr am neuen Tag (`lastShownDay`).

**Aufbau im Samsung-Stil (2026-12-24):** Über dem Kalender steht nur `components/ViewBar.tsx` (eine Zeile: Menü, Zeitraum, „Heute“, „Neuer Termin“, ab
768 px Pfeile). Alles Seltene steckt in `CalendarMenu.tsx`: Ansichten, Größer/Kleiner, Aufgaben, Person. Ein gewählter Personenfilter bleibt als „Nur …“
sichtbar. `useRoom.ts` misst den Platz bis zum unteren Rand; großer Monat und Zeitleiste füllen ihn genau, die Seite selbst rollt dann nicht.
- **Woche** auf allen Geräten: Leiste mit sieben Tagen (`WeekStrip`), darunter der gewählte Tag wie in der Tagesansicht.
- **Zeitleiste** von 0:00 bis 0:00, immer für einen Tag. Linien für halbe Stunden ab 72 px je Stunde, für Viertelstunden ab 160 px.
- **Monat** (`MonthView.tsx`): Alle Wochen sind immer da, der Rahmen zeigt mehr oder weniger davon. Höhe und Verschiebung setzt `place` beim Ziehen direkt am
  Element, React erfährt nur, wie viele Titel passen.

**Gesten im Kalender (2026-12-24):** `shared/ui/gesture-zone.tsx` (Berührungen, auch für die Finanz-Reiter), `shared/lib/swipe.ts` und `data/gestures.ts` (Rechnen, je Gerät gemerkte Größen).
**Regel: Jede Geste hat auch einen Knopf- oder Tipp-Weg.** Wischen, Zoomen und der Griff speichern nie etwas an Terminen.
- **Wischen** blättert, ohne Schritt im Verlauf; in der Woche auf der Leiste wochenweise, darunter tageweise. Nicht im Terminplan und nicht in den äußeren
  24 px (Zurück-Geste des Geräts). Bereiche mit `data-no-swipe` (Griff) behandeln ihre Berührungen selbst.
- **Griff unter dem Monat**, drei Stufen (`homebase.calendar.month`): Eine Woche, klein (Punkte), groß (Titel, füllt den Bildschirm). Ziehen, Antippen
  (Woche/klein), Pfeil hoch/runter oder Menü. Startwert Handy klein, sonst groß; „Eine Woche“ wird nicht gemerkt. Unter Woche und klein steht der gewählte Tag,
  bei groß öffnet ihn der Tipp als Blatt.
- **Zeitleiste zoomen** (`homebase.calendar.hour`, 24 bis 200 px je Stunde, Startwert 48): zwei Finger oder Menü, die Uhrzeit unter den Fingern bleibt
  stehen. Kästchen bleiben immer mindestens 44 px hoch (`dayLayout`, `least`).
- **Tipp auf den Zeitraum** öffnet `JumpDialog` (Monat oder genaues Datum). „Heute“ ist ein Symbol mit der Tageszahl.
- Wischen und Zoomen nutzen Touch- statt Pointer-Ereignisse, weil nur sie das Rollen des Browsers aufhalten; `touchmove`/`touchend` hängen am berührten
  Element, denn beim Blättern verschwindet oft genau das Element unter dem Finger.

**Termine verschieben (2026-12-24):** `components/MoveZone.tsx` (Finger und Maus), `data/move.ts` (Rechnen, Speichern, Rückgängig).
- Finger: 400 ms drücken, Maus: sofort ziehen. Griffe tragen `movable(item, day)`, Ziele sind Tage mit `data-day` (Wochenleiste, großer Monat) und die
  Zeitleiste (Viertelstunden, rollt am Rand mit). Die Dauer bleibt. Knopf-Weg: „Bearbeiten“ (im Monat am Handy sind die Titel klein).
- Gespeichert wird erst beim Loslassen, über dieselben Wege wie das Formular (`updateEvent`, `updateDay`). Escape, Fensterwechsel oder ein Ziel außerhalb: nichts passiert.
- **Serien** fragen „Nur diesen Termin“ oder „Alle“. Ein schon verschobener Einzeltag wandert ohne Frage allein weiter. `movedSeries` rechnet den neuen Rhythmus;
  bei mehreren Wochentagen wandert nur der gezogene. Lässt sich das nicht als Regel ausdrücken (täglich, Tag schon belegt, um einen ganzen Takt verschoben), gibt es nur „Nur diesen Termin“.
  Fallen einzeln geänderte Tage weg, wird vorher gewarnt.
- **Rückgängig** merkt sich den Stand vor und nach dem Verschieben (`MoveUndo`) und stellt den alten immer vollständig her. Wurden Zeitpunkt oder einzelne
  Tage inzwischen weiter geändert (auch von anderen), ändert es nichts und meldet das. Ein neuer Titel am Termin bleibt erhalten.
- Aufgaben, Feiertage und alles bei Gästen haben keinen Griff.

**Aufgaben, Personen und Feiertage im Kalender (6b, Schritt 2):**
- **Aufgaben** werden nur gerechnet, nie kopiert. Zugriff ausschließlich über `tasks/api.ts`; `calendarTasks` stellt sie an ihren wirksamen Termin,
  Überfälliges auf heute. Spätere Wiederholungen (`upcomingDue`, höchstens ein Jahr voraus) sind Vorschau: blass, nicht abhakbar, angenommen
  wird, dass jeder Termin an seinem Tag erledigt wird. Schalter je Gerät (`homebase.calendar.tasks`), im Jahr keine Aufgaben. Ist der Bereich
  Aufgaben auf dem Gerät ausgeblendet, fehlen sie auch im Kalender.
- **Personenfilter** (`calendar/data/filter.ts`) gilt je Tag einer Serie. Ohne Person bleibt ein Termin sichtbar, ohne Zuständige eine Aufgabe.
  Er wird nicht gemerkt und verschwindet beim Verlassen der Seite, damit nicht unbemerkt etwas fehlt.
- **Feiertage** (`shared/lib/holidays.ts`) rechnet die App selbst, ab 1995, mit den Regeln aller Bundesländer (auch einmaligen). Neue Gesetze trägt
  man dort in `RULES` ein. Das Bundesland steht am Haushalt (`holiday_region`), Unbekanntes zählt wie „keine“.

**Notizen schreiben (seit 2026-12-23, `src/modules/notes/rich/`, Tiptap):** Die Gestaltung ist beim Schreiben sofort sichtbar, gespeichert
wird weiter Markdown in `body_md`. `parse.ts` liest mit demselben Baustein wie die Leseansicht (react-markdown), `write.ts` schreibt zurück;
`@tiptap/markdown` (Beta) wird bewusst nicht benutzt.
- **Öffnen speichert nie:** `hasChanges` vergleicht mit dem Entwurf, wie er geladen wurde. Ohne Änderung liefert der Editor genau den alten Text.
- **Unberührtes bleibt Zeichen für Zeichen**, neu geschrieben wird nur der geänderte Absatz oder Listenpunkt (auch `*` statt `-`, `__fett__` usw.).
- Neu Geschriebenes wird sofort wieder gelesen und verglichen; `\` kommt nur davor, wo der Text sonst etwas anderes bedeutete.
- Jede Zeile ist im Editor ein eigener Absatz, jede Leerzeile ein leerer.
- **Unterstreichen** kennt Markdown nicht, gespeichert wird `<u>…</u>`. Nur dieses eine Paar wird erkannt (`rehypeUnderline`), anderes HTML
  bleibt sichtbarer Text und wird nie ausgeführt.
- **Tabellen** (`table.ts`, `@tiptap/extension-table`): übliche Markdown-Tabellen, in jeder Zelle eine Zeile Text. Neu geschrieben wird nur
  die geänderte Zeile, bei neuen oder gelöschten Spalten die ganze Tabelle. Eingabetaste: nächste Zelle, am Ende neue Zeile, in einer
  leeren letzten Zeile geht es darunter weiter. Hat eine Zeile mehr Zellen als der Kopf, öffnet die Notiz im einfachen Textfeld.
  Hunderte Ebenen ineinander, Riesentabellen und Tausende Zeilen am Stück (`isTooComplex`) zeigt auch die Leseansicht als einfachen Text.
- **Fotos** (`photo.ts`, `components/PhotoView.tsx`, `NotePhoto.tsx`): `![Foto](datei:<pfad>)` allein auf einer Zeile, höchstens 20. Im Editor ein
  eigener Baustein, der nie in Listen, Zitaten oder Tabellen steht. Nur Pfade der App gelten als Foto, fremde Bilder werden nie geladen. Die Rücktaste darunter
  markiert es zuerst. Ablage und Aufräumen: SYNC.md 7a.
- **Fotogröße und Seite** (`photoText.ts`): Zusatz in der Beschreibung, `![Foto, links, 25 Prozent](datei:<pfad>)`. Zur Wahl stehen Klein (25),
  Mittel (50) und Volle Breite (100), neue Fotos kommen als Mittel (`newPhotoAlt`); bei Klein und Mittel dazu `links` oder `rechts`: Dann läuft der Text daneben weiter (`photoPlace` in
  `NotePhoto.tsx`). Mittlere Fotos haben Text neben sich erst ab 36rem Textbreite (Container-Abfrage), am Handy nur kleine; kleine sind mindestens
  128 px breit. Die gewählte Seite bleibt am Handy trotzdem gespeichert. Wer Klein oder Mittel wählt, bekommt „links“ vorbelegt; die Seite noch
  einmal antippen schaltet sie aus. Fotos stehen immer untereinander; Tabellen, Code und Trennlinien beginnen unter dem Foto, verschachtelte Listen rücken als Ganzes daneben.
- **Vorhandene Fotos bleiben, wie sie sind:** ohne Zusatz automatische Größe (höchstens 70 % der Bildschirmhöhe), auch frühere Größen wie
  75 Prozent; ohne `links`/`rechts` nie Text daneben. Die Datei bleibt gleich. Die Breite steht am Ende, damit ältere Fassungen der App sie verstehen und den
  Rest behalten. Die Leseansicht stapelt weiter wie bisher und lässt den Text nur fließen, wenn ein Foto eine Seite hat (`hasSidePhoto`).
- **Bedienung:** Lesen: Ein Tipp öffnet das Vollbild. Schreiben: Ein Tipp zeigt eine schwebende Leiste (Größe, Seite, Vollbild, Entfernen), markiert das
  Foto aber nicht (sonst ginge es beim Tippen verloren). Ein noch nicht geladenes Foto zeigt den Platzhalter immer in voller Breite. Grenzen: Um ein
  geändertes Foto stehen danach Leerzeilen. Verschwindet das Foto durch ein anderes Gerät, während sein Vollbild offen ist, tut einmal „Zurück“ nichts.
- Bilder von Webseiten, Fußnoten, Verweis-Definitionen und eigene HTML-Blöcke kann der Editor nicht: Solche Notizen öffnen im einfachen
  Textfeld (`PlainTextField`). Dasselbe gilt, falls beim Einlesen auch nur ein Zeichen fehlen würde.
- Bekannte Grenzen: Leerzeichen am Zeilenanfang werden nicht gespeichert (die Leseansicht zeigte sie nie); in einem Textblock mit rund
  1000 Zeilen ohne eine einzige Leerzeile wird das Tippen träge. Abhak-Listen sind davon nicht betroffen.
- **Links (Block D):** `rich/link.ts` (Knopf, Leiste „Öffnen, Ändern, Entfernen“; bloße Adressen werden nur eingefärbt), `data/links.ts` (nur http/https, keine Zugangsdaten in der Adresse). Beim Lesen macht `rehypeLinkCards`
  aus einem Link, der allein in seiner Zeile steht, eine große Fläche (`LinkCard`). Von der Seite wird nichts geladen.
- **Zeichnen (Block D):** `DrawingDialog` mit `data/drawing.ts`. Zeichnungen sind PNG mit der Beschreibung „Zeichnung“, bemalte Fotos „Bemaltes Foto“; beides sind gewöhnliche Notizfotos, ältere Fassungen zeigen sie an.
- **Aufnahmen (Block D):** `RecordDialog` (MediaRecorder, Mikrofon geht beim Schließen immer aus), `AudioPlayer`, `data/recording.ts` (Format, Höchstdauer, Höchstgröße). Im Text `![Aufnahme, 83 Sekunden](datei:….m4a)`, im Editor
  derselbe Baustein wie ein Foto, zählt mit in die 20 je Notiz.
- **Verschieben:** `movePhoto` tauscht Foto, Zeichnung oder Aufnahme mit dem Baustein darüber oder darunter.
- Tests: `rich.test.ts` (Öffnen, lange Notizen und Abhak-Listen, zufällige Änderungen; mehr davon mit `FUZZ_FROM`/`FUZZ_COUNT`).

**Export (ab 3c):** Einstellungen → „Daten exportieren“ (`shared/db/exportData.ts`). Liest aus der lokalen
Datenbank alle registrierten Sync-Tabellen (`useData().tables`), nur den aktiven Haushalt, ohne gelöschte Zeilen,
und speichert `homebase-export-JJJJ-MM-TT.json` (Format `homebase-export`, Version 1). Funktioniert offline.
**Mit Fotos** (vorbelegt, `shared/import/backup.ts`) wird es eine ZIP-Datei: dieselbe JSON-Datei und der Ordner `fotos` mit den Fotos, auf die eine mitgenommene Zeile zeigt
(`photos` in den Import-Regeln). Was nicht auf dem Gerät liegt, wird vorher geladen; fehlt danach eines, fragt die App. Nicht verschlüsselt. Grenzen: 200 MB Fotos, 20.000 Zeilen.
ZIP-Code: `shared/lib/zip.ts` (schreibt unkomprimiert, liest auch neu gepackte Dateien).
Private Einträge („Nur für mich“) kommen nur mit, wenn man es ankreuzt (die Frage erscheint nur, wenn es welche gibt).
Neue Module sind automatisch enthalten, sobald ihre Tabellen registriert sind. Vergessene Artikel kommen nur mit, wenn sie noch auf einer Liste oder
im Vorrat stehen (sonst hätte der Eintrag keinen Namen). Einmal im Monat erinnert die App daran (`shared/db/exportReminder.ts`, `useExportDue`; am Handy nur ein Punkt am Zahnrad; der nächste Tag
steht in `profiles.settings.layout.exportDue`, „never“ = abgeschaltet).

**Import (seit 2026-12-24, `shared/import/`, Tests in `src/app/import.test.ts`):** Einstellungen → „Daten importieren“ liest einen Homebase-Export ein.
- **Grundsatz: nur hinzufügen.** `addRows` legt neue Zeilen mit `bulkAdd` an; gibt es eine ID schon, scheitert alles. Erste Ausnahme: Gelöschtes mit
  fester ID (Artikel, Mindestbestand), das man in der Vorschau ausdrücklich ankreuzt, wird wiederhergestellt.
- **Ablauf:** Datei lesen (`file.ts`, nur auf dem Gerät) → Abgleich, ohne den geht es nicht → Plan (`plan.ts`, schreibt nichts) → Vorschau und Auswahl →
  bei gemeinsamen Haushalten Rückfrage mit Name und Anzahl → Abgleich → `applyImport`: eine Transaktion, in der neu gerechnet wird. Hat sich an der
  Auswahl etwas geändert, wird nichts gespeichert.
- **IDs:** aus Ziel-Haushalt und ID in der Datei (UUID v5), bei Privatem zusätzlich aus dem Konto. Dieselbe Datei zweimal ergibt „schon da“; wurde
  die Kopie gelöscht, gilt beim ausdrücklichen Ankreuzen die nächste ID. Tabellen mit fester ID folgen ihrer eigenen Formel.
- **Regeln je Tabelle:** `data/importRules.ts` im Modul (Manifest `importRules`, wird erst beim Import geladen), Katalog in `shared/catalog/importRules.ts`.
  `read` nennt jede Spalte einzeln und prüft sie; danach prüft das Schema der Tabelle. Die Datei gilt als fremd. **Neue Tabelle = neue Regel, sonst kommt sie nicht mit.**
- **Aufgaben** kommen mit dem nächsten offenen Termin (`effectiveDue`), Erledigtes gar nicht. Personen werden über ihr Konto zugeordnet, Fremde fallen weg.
- **Vorlagen:** Hat das Ziel z. B. noch keine Kategorien, kommen die Vorlagen des Bereichs mit, sonst legte er sie nie mehr an.
- **Fotos** (seit 2026-12-29, Tests in `src/app/backup.test.ts`): Jedes Foto wird geprüft (`shared/files/photoCheck.ts`: echtes WebP/JPEG/PNG, bis 2 MB und 1600 px), bekommt einen neuen
  Dateinamen im Ziel-Haushalt und wird wie ein neu aufgenommenes hochgeladen. Ohne brauchbares Foto kommt der Eintrag ohne.
- **Fehlende Fotos ergänzen:** zweite Ausnahme vom Grundsatz, nie vorbelegt. Ein vorhandener Eintrag mit **leerem** Fotofeld bekommt das Foto aus der Datei (nicht bei Notizen).
  Ist nur die Datei verloren gegangen, kommt sie unter demselben Pfad zurück, die Zeile ändert sich nicht; das lässt sich nicht zurücknehmen.
- **Zurücknehmen:** Merkzettel des letzten Imports in `_meta` (je Gerät). Entfernt nur Unverändertes, worauf nichts Bleibendes zeigt; Vorlagen bleiben. Leert dabei die Fotofelder und merkt die Dateien zum Löschen vor.
- Grenzen: höchstens 20 MB Einträge, 200 MB Fotos und 20.000 Zeilen; umbenannte Artikel führen auch im Ziel zum neuen Namen; ein Export aus dem persönlichen Haushalt ist in einem gemeinsamen
  für alle sichtbar (Hinweis in Vorschau und Rückfrage); nach dem Zurücknehmen gilt der Inhalt als „hier schon
  einmal gelöscht“ und ist beim nächsten Mal nicht angekreuzt.

Die Navigation wird automatisch aus der Registry gebaut (`buildNavigation`, mit Tests). Auf Handy und iPad gibt es keine Leiste, dort ist die Startseite der Verteiler.
Die Seitenleiste (PC) zeigt „Start“, die gewählten Bereiche (Standard: alle), „Alle“ und fest unten die Einstellungen.
Leere Platzhalterseiten gibt es nicht.

**Eigene Anordnung (seit 2026-12-23, `shared/modules/layout.ts`, mit Tests):** liegt im eigenen Profil unter
`profiles.settings.layout` = `{ tileOrder, hiddenTiles, tilesToday, tileSizes, tileSpots, phoneOrder, phoneHidden, phoneSizes, phoneSpots, phoneColumns, phoneMarks, phoneToday, padOrder, padHidden, padSizes, padSpots, padColumns, padMarks, padToday, side, sideKnown, at }` (Modul-IDs; `phone…` gilt nur für die Startseite am Handy, `pad…` für das iPad, `tile…`/`hiddenTiles` nur für den PC; `side` ebenso für die Seitenleiste, `null` = alle Bereiche, `[]` = nur
„Start“). Frühere Felder `bar`, `barKnown` (Handy-Leiste) und `name` (Begrüßung) bleiben unberührt im Profil, die App liest sie nicht mehr. Kommt später ein Modul dazu, steht es
auch in einer schon angepassten Seitenleiste am Ende (`sideKnown` = Bereiche, die es beim letzten Anpassen gab). Gespeichert wird das erst mit der nächsten eigenen Änderung; einmal herausgenommen, bleibt es weg. Kein neues Feld in der Datenbank, das Profil wird schon synchronisiert und ist nur für einen selbst
lesbar; auch Gäste dürfen ihre Anordnung ändern. Geändert wird immer über `useLayout().change(…)`: liest, ändert und
speichert in einer Transaktion, andere Einstellungen und unbekannte IDs (neuere App-Version) bleiben erhalten. Neue Module
erscheinen von selbst am Ende der Startseite. Ändern zwei Geräte kurz nacheinander, wird je Feld zusammengeführt
(`at` = Änderungszeit je Feld, `mergeProfiles`, SYNC.md 4g); nur beim selben Feld gilt die neuere Änderung.
Ein anderes Gerät übernimmt die Änderung mit dem nächsten Abgleich (höchstens etwa eine Minute, solange die App offen ist).

**Finanzen (Phase 9, Teil 1, `src/modules/finance/`, `/finanzen`):** Eine Tabelle `finance_entries`; `kind` = Einnahme, Ausgabe oder Budget,
`once_on` gesetzt = einmalig (Teil 2 unten).
- **Rechnen** (`data/finance.ts`, seit 2026-12-28, VISION 6.3b): immer ein echter Monat. `amountIn` sagt, was ein Eintrag in einem Monat zählt: Monatliches immer, auch ohne Datum und vor „gilt ab“; Selteneres
  voll in seinen Abbuchungsmonaten (gleich `debitsIn`, also wie im Kalender), sonst `null`; ohne Monat nie (`missesMonth`, die App rät nicht); Einmaliges in seinem Monat. Der Monat von „läuft bis“ zählt bei Monatlichem
  noch ganz. `reserveOf` („Monatlich zurücklegen“) ist nur Info. Der 31. wird in kurzen Monaten der letzte Tag.
- **Formular** (`data/form.ts`): fragt nur Monat (`slot`) und Tag, gespeichert wird weiter ein Datum je Stufe. Unberührtes bleibt Zeichen für Zeichen, Öffnen und Speichern ohne Änderung schreibt nichts. Bei neuem Betrag oder
  Rhythmus erscheint „Gilt ab“ (sofort oder später); schon Geplantes steht unter dem Betrag und lässt sich entfernen.
- **Seite:** Monatswechsler (laufender Monat bis zwei Jahre voraus, wird nicht gemerkt), Übersicht, fünf Reiter mit „Zusammen“. Kündigungsfristen gelten unabhängig vom Monat, ihre Summe ist auf den Monat umgerechnet.
  Schalter „Budgets einrechnen“: `layout.financeBudgets` im Profil, gilt auch für Kachel und Widget (dort „ohne Budgets“).
- **Wischen** nach links/rechts wechselt den Reiter wie ein Tipp (`GestureZone` nur um den Inhalt darunter, nicht um Monatswechsler, Übersicht und Reiterzeile; die äußeren 24 px gehören der Zurück-Geste). Kein Schritt im Verlauf, kein Ringschluss.
- **Zwei Töpfe**, nie zusammengerechnet; Adresse `?topf=alle`, `?ansicht=einnahmen|fixkosten|budgets|einmalig|fristen`, einmalig `?eintrag=<id>` und `?neu=eintrag`. Im persönlichen Haushalt gibt es nur einen.
- **Gäste:** `membersOnly` im Manifest nimmt den Bereich aus Leisten, Kacheln und Einstellungen (`RoleModules`) und schickt die Adresse zur Startseite; `membersOnly` an der
  Tabelle räumt das Gerät auf (SYNC.md 4b). Eigentlicher Schutz ist die RLS.
- **Beträge verbergen:** je Gerät (`homebase.finance.hidden`), überall über `<Money>`; der Betrag steht dann auch nicht im Seiteninhalt. Neue Stellen mit Beträgen müssen `<Money>` benutzen.
- **IBAN** (`data/iban.ts`): Bezeichnung, Kategorie, Notiz und Import lehnen sie ab.

**Finanzen, Teil 2 (Budgets, Einmaliges, Diagramm, Kalender):** Keine DB-Änderung, `0021` kannte `budget` und `once_on` schon.
- **Frei verfügbar** = Einnahmen − Fixkosten (− Budgets, wenn eingeschaltet) ± Einmaliges des Monats (`summary`). Einmaliges zählt nur im Monat von `once_on`; `activeStep` liefert dafür
  nie eine Stufe, damit es nirgends monatlich mitläuft. Budgets und Einmaliges werden nicht verrechnet, das Formular weist nur darauf hin (`budgetFor`, je Topf).
- **Formular:** Ein Budget hat nur „Wofür?“, das ist Bezeichnung und Kategorie zugleich. Einmaliges und Regelmäßiges lassen sich nicht ineinander umwandeln.
- **Diagramm:** Fixkosten des gezeigten Monats nach Kategorie, von Hand gezeichnet; bei „Beträge verbergen“ fehlt es. Das Jahresdiagramm gibt es seit 2026-12-28 nicht mehr.
- **Kalender** nur über `finance/api.ts`, gerechnet, nie kopiert: `debitsIn` zeigt Abbuchungen erst ab dem eingetragenen Termin (Vergangenes wird nicht erfunden),
  höchstens 366 Tage voraus. Schalter je Gerät (`homebase.calendar.finance`), nicht im Jahr, nichts bei Gästen oder ausgeblendetem Bereich. Privates gehört beim
  Personenfilter zu mir, Gemeinsames bleibt immer sichtbar.
- Bekannte Grenzen: Monatliches, das erst später beginnt, zählt sofort mit. Der Kalender zeigt Abbuchungen erst ab dem gespeicherten Beginn.
- Geräte mit der alten App-Fassung zeigen und zählen Budgets und Einmaliges erst nach dem Update.

**Zurück-Taste:** Blätter „Alle Bereiche“ und „Startseite bearbeiten“ sind ein eigener Verlaufsschritt
(`shared/lib/useHistoryOverlay.ts`), Zurück schließt sie. Für alle übrigen Blätter und Fenster (`Sheet`, `Dialog`) fängt `shared/lib/backCloses.ts` (mit Tests) den Schritt
ab, geht wieder vor und schließt nur das oberste; ohne eigenen Verlaufsschritt, damit das Schließen und Weitergehen in den Formularen unberührt bleibt. Wer ein Blatt mit `useHistoryOverlay`
öffnet, gibt `ownStep` mit. Aufklappmenüs gehören nicht dazu. Unteransichten fragen mit `hasListBelow()`, ob Zurück zur Übersicht führt.

**Ungespeichertes (seit 2026-12-26):** Zurück, X, „Abbrechen“, Esc und Tippen daneben gehen bei `Sheet` und `Dialog` alle durch `shared/ui/unsaved-guard.tsx`. Hat ein Formular darin etwas Geändertes
gemeldet, fragt die App „Änderungen verwerfen?“ (Verwerfen / Weiter bearbeiten). Formulare melden sich mit `useUnsaved({ alle Felder })` aus `shared/lib/unsaved.ts` (mit Tests): verglichen wird mit dem Stand beim
Öffnen, Zurückgenommenes zählt also nicht. `null` heißt „nichts zu verlieren“ (lädt noch, schon fertig). Schließt der Code das Blatt selbst, z. B. nach dem Speichern, kommt keine Frage. Knöpfe, die im Blatt den Inhalt
wechseln oder es schließen, ohne zu speichern (z. B. „Aufgebraucht“), nehmen `useLeaveUnsaved()`. `locked` am Blatt sperrt das Schließen während einer Anfrage, ohne zu fragen. Ein neues Rezept fragt, bevor
es einen angefangenen Entwurf ersetzt. Ohne Frage behalten Rezepte (Entwurf) und Notizen (speichern von selbst) ihren Text.

Schritte (Checkliste):
1. Migration `supabase/migrations/00NN_<modul>.sql` mit Tabellen nach dem Standardmuster
   (Pflichtspalten, Trigger, RLS-Vorlage aus `docs/DATENBANK.md`). Vorher fragen!
2. zod-Schemas in `schemas.ts`, Dexie-Tabelle in `data/`, Sync-Registrierung (eine Zeile Konfiguration).
3. Seiten, Komponenten, Hooks.
4. Manifest in `index.ts` und Eintrag in `src/app/modules.ts`.
5. Texte in `src/shared/i18n/de.ts`.
6. Tests, Doku (`DATENBANK.md`, `VISION.md`, `CLAUDE.md`).

**Regeln zwischen Modulen**
- Ein Modul importiert aus einem anderen Modul **nur** dessen `api.ts`
  (z. B. Vorrat ruft `shoppingApi.addToList(itemId, menge)` auf). Nie dessen `data/` oder `components/`.
- Gemeinsame Daten, die mehrere Module brauchen (bekannte Artikel, Kategorien), liegen in einem
  eigenen kleinen Bereich `src/shared/catalog/` statt in einem Modul. So hängt Vorrat nicht vom Einkauf ab.
- `shared/` importiert niemals aus `modules/`.

---

### Globale Suche und „Schnell hinzufügen“ (2026-12-25)
- **Aufbau:** `shared/search/` rechnet und zeichnet nichts Bereichseigenes: `match.ts` (Wörter, Markieren, Ausschnitt, Reihenfolge; mit Tests),
  `useSearch.ts` (lädt die Bereiche, liest live aus Dexie). Jeder Bereich liefert über `search` im Manifest alles Durchsuchbare als
  `SearchEntry` (`modules/<m>/search.ts`), nachgeladen erst beim Suchen. Seite: `app/pages/SearchPage.tsx`, Adresse `/suche?q=`.
- **Datenschutz:** nur der aktive Haushalt, nur lokal, nur gelesen. Ein Bereich gibt nie rohe Zeilen weiter, sondern nutzt seine Funktion, die
  Gelöschtes und fremdes Privates aussiebt (`visibleNotes`, `visibleEntries`, `calendarRows`, `toTaskViews`). Test für alle Bereiche:
  `src/app/search.test.ts`. Gäste: keine Finanzen. Auf dem Gerät ausgeblendete Bereiche fehlen.
- **Verborgene Beträge:** Treffer der Finanzen zeigen Beträge nur über `Money`. Beim Auge bleibt auch der Notiztext verdeckt (`secret`).
- **Treffer:** Alle Wörter müssen vorkommen (ohne Groß/Klein, Umlautpunkte, Akzente; „Aepfel“ findet „Äpfel“ nicht). Genau so Benanntes zuerst, dann
  Titel, dann Text, zuletzt Erledigtes und Vergangenes. Serien stehen einmal da (`nearestOccurrence`), dazu Tage mit eigenem Text.
  Je Bereich drei Treffer, dann „Alle N anzeigen“.
- **Zurück:** Aufgeklapptes und Rollstand stehen im Verlauf (`state`), die Eingabe per `replace` in der Adresse. Notizen bekommen `state.from = 'suche'`.
  Gäste landen bei Aufgaben und Vorrat in der passenden Ansicht, dort gibt es für sie kein Blatt.
- **Taste „/“** (`useSearchKey`): nie beim Schreiben, bei offenem Blatt oder Menü.
- **Plus:** `quickAdd` im Manifest: eine einmalige Adresse (Aufgabe, Termin, Notiz) oder ein eigener Inhalt (Einkauf, `QuickAddToList`). Eintragen
  läuft mit der Einkaufsseite über dieselbe Warteschlange (`shopping/data/addQueue.ts`). Vorlagen entstehen erst beim Öffnen von „Einkauf“.
- **Startseite:** Die Zeile ist ein Element mit der ID `search` (`SEARCH_TILE`) in `tileOrder`/`hiddenTiles`, am Handy in `phoneOrder`/`phoneHidden` (dort ohne Plus, das ist das Element `add`). Kennt eine gespeicherte Reihenfolge sie noch
  nicht, steht sie ganz oben (`homeOrder`).
- **Bekannte Grenze:** Ist in einer Einkaufsliste auf diesem Gerät ein Geschäft gefiltert, kann der gefundene Eintrag dort ausgeblendet sein; die Liste sagt das.

### Rezepte, Teil 1 (2026-12-25, Plan und Beispieltabelle in VISION 6.4)
- **Aufbau:** `modules/recipes/data/`: `amounts.ts` (Mengenregel, reine Rechnung), `kitchen.ts` (liest Vorrat, Listen und Vorgemerktes und stellt sie dem Rezept
  gegenüber), `repository.ts` (alles Schreiben), `parseIngredient.ts`/`parseRecipe.ts` (Text erkennen, nur auf dem Gerät), `similar.ts` (ähnliche Artikel),
  `draft.ts` (Formular). Adressen: `/rezepte?rezept=<id>`, `&modus=neu|bearbeiten`, einmalig `?neu=rezept`. Ab 1024 px Liste und Rezept nebeneinander.
- **Mengenregel:** Verglichen wird nur Gewicht mit Gewicht, Volumen mit Volumen, Stück mit Stück oder gleiche Einheit. Küchenmaße (EL, Prise …) werden nie
  gerechnet. Lässt sich etwas nicht vergleichen, steht „Reicht das?“ da und die Zutat ist nicht ausgewählt. Jede Zeile der Beispieltabelle ist ein Test (`amounts.test.ts`).
- **Ein Tipp:** schreibt fehlende Mengen auf die Liste (vorhandene Einträge werden erhöht, nie verringert, Abgehaktes bleibt) und merkt das Gericht vor, in einem
  Schritt. „Rückgängig“ nimmt genau das zurück und lässt stehen, was inzwischen jemand anders geändert hat.
  Steht der Artikel in einer nicht vergleichbaren Einheit auf der Liste, kommt der Bedarf je Gericht in die Notiz („Für „Suppe“: 2“); eine frühere desselben Gerichts wird ersetzt.
- **Einkauf und Vorrat** nur über ihre `api.ts`: `readShopping`, `topUpLists`, `undoTopUpLists`, `readStock`. Eintragen läuft über die Warteschlange des Einkaufs.
- **Speichern** schreibt nur, was sich gegenüber dem Stand beim Öffnen geändert hat; Änderungen anderer an anderen Feldern bleiben. Öffnen speichert nie.
  Neue Artikel entstehen erst beim Speichern. Ungespeichertes bleibt beim Zurückgehen im Arbeitsspeicher („Weiterschreiben“), samt dem Stand, auf dem es aufbaut, nach dem Schließen der App ist es weg.
  Neues überschreibt nie Vorhandenes: Ist die ID aus der Adresse schon vergeben (zweiter Tab, gelöschtes Rezept), bekommt das neue Rezept eine eigene.
- **Umbenannte Artikel:** `repairMergedIngredients` zieht Zutaten mit um, wie bei Liste und Vorrat.
- **Texterkennung fragt nach**, statt zu raten: „2–3 Eier“, „gr.“ unter 50 (Gramm oder groß?), ähnliche Artikel („Apfel“, „Äpfel“). Ab 50 gilt „gr.“ als Gramm.
- **Export/Import:** Rezepte, Zutaten und Fotos ja, Vorgemerktes ohne Tag nein (geplante Gerichte: siehe Block G).
- **Grenzen:** Vorgemerktes ohne Tag zählt 14 Tage. Zwei Rezepte mit gleichem Titel teilen sich ihre Notiz auf der
  Liste; passt sie nicht mehr in 200 Zeichen, bleibt die alte stehen.

### Rezepte, Block G: Import, Wochenplan, Kochen (2026-12-31, Plan in VISION 6.4a)
- **Adressen:** `/rezepte?ansicht=woche` (`&woche=<Tag>`, sonst diese Woche), `?rezept=<id>&modus=kochen`, einmalig `?neu=geteilt`.
- **Import von einem Link:** `shared/household/fetchRecipe.ts` ruft die Serverfunktion `homebase-import-recipe` auf, erst nach einem Tipp. Jede Zutatenzeile läuft durch die
  vorhandene Erkennung, danach dasselbe Formular wie bei „Aus Text einfügen“; vorher entsteht nichts. YouTube wird an der Adresse erkannt und nie abgerufen, der Link wird das Video.
- **Teilen-Menü (Android):** `share_target` im Manifest; `shared/pwa/shareTarget.ts` nimmt Link und Text beim Start aus der Adresse und merkt sie bis nach dem Anmelden.
- **Rechnung** ohne Datenbank in `data/kitchen.ts` (Bedarf, wer Anspruch hat, Woche) und `data/cook.ts` (Abziehen, Rückfragen, „Was kann ich kochen?“), Schreiben nur in `data/repository.ts`.
  `listed_at` heißt „Einkauf erledigt“: Nur solche Gerichte beanspruchen Vorrat und Liste. Vorgemerktes ohne Tag gilt immer als erledigt.
- **„Gekocht“** läuft überall über `components/useCook.tsx`: Rückfrage (schon gekocht, anderer Tag), vermerken, dann Abziehen anbieten. Das Element steht außerhalb der Seiten, damit es den
  Wechsel vom Kochmodus zum Rezept übersteht. Abgezogen wird mit dem Stand beim Tipp, ein „Rückgängig“ für Vorrat, Liste und Gericht.
- **Kochmodus:** Stand je Rezept in localStorage (`homebase.cooking.<id>`), bis „Fertig“ oder einen Tag. Bildschirm an über die Wake-Lock-Schnittstelle, sonst Hinweis.
- **Kalender und „Heute“** lesen über `recipes/api.ts` (`useDishLines`), nie als Kopie. Schalter „Gerichte“ je Gerät (`homebase.calendar.dishes`).
- **Sicherung einlesen:** offene Gerichte mit einem Tag ab heute kommen mit, ihr Einkauf gilt als nicht erledigt. Kommt das Rezept nicht mit, bleibt sein Name als freier Text.

### Benachrichtigungen, Schritt 1 (Block H, 2027-01-01, Plan in VISION 6.12)
- **Weg einer Meldung:** Zeitplan in der Datenbank (alle 5 Minuten, `0028`) → Serverfunktion `homebase-push` → Zustelldienst von Google, Apple, Mozilla oder Microsoft → `public/push-sw.js` (lädt der erzeugte Service Worker
  über `importScripts` mit). Im Entwicklungsmodus gibt es keinen Service Worker, also auch keine Meldungen.
- **Texte** rechnet `src/app/push/day.ts`, gepackt als `homebase-push/day.js` (`day.test.ts`). Wer dort etwas ändert, muss die Serverfunktion neu veröffentlichen.
- **Gerät:** `shared/push/push.ts`. Der Server merkt sich die Adresse je Sitzung und gibt sie nicht heraus; ob es hier an ist (und für welches Konto), steht in `homebase.push` im localStorage. Beim Start wird die Adresse erneuert.
  Abmelden und „Daten auf diesem Gerät löschen“ beenden zuerst den Empfang im Browser (auch ohne Internet, wartet nur wenige Sekunden); klappt es nicht, holt es der nächste Start nach. Die Sitzung auf dem Server nimmt den
  Eintrag mit. Meldet sich ein anderes Konto an, endet der Empfang des vorigen. Nur der letzte Wunsch zählt: Ausschalten gewinnt gegen ein Eintragen, das noch läuft.
- **Konto:** `shared/push/settings.ts` liest und schreibt `push_settings` direkt, nur online. Geschickt wird nur das Geänderte. Der letzte Stand liegt im Gerät, damit „Dein Tag“ offline dasselbe zeigt.
- **„Dein Tag“** (`#/heute`, `src/app/push/DayPage.tsx`, Rechnung in `dayList.ts`): dieselbe Auswahl wie die Meldung, aber ungekürzt, mit Ziel je Zeile und aus den Daten auf dem Gerät. Alle Haushalte, der Tipp wechselt bei Bedarf
  den Haushalt. `dayList.test.ts` vergleicht Seite und Meldung: Ändert sich eine, muss die andere mit.
- **Antippen bei offener App:** Der Service Worker schickt die Adresse an die App, `PushListener.tsx` öffnet sie. Ist irgendwo etwas ungespeichert (`whenSaved` in `shared/lib/unsaved.ts`), erst nach dem Speichern oder Verwerfen.
  iPhone und iPad wechseln die Adresse selbst, am Service Worker vorbei; das fängt `backCloses.ts` ab. Gewartet wird, bis das Blatt ganz zu ist, auch nach dem Speichern (z. B. beim Einladungscode). Lädt iPadOS die App dabei ganz neu,
  kann sie das nicht verhindern. Ziele außerhalb der App werden nie geöffnet.

### Benachrichtigungen, Schritt 2: Erinnerungen, Neues, Ruhezeit (Block H, 2027-01-01)
- **Texte** rechnet `src/app/push/now.ts` (`now.test.ts`), gepackt mit in `homebase-push/day.js`. Wer dort etwas ändert, muss die Serverfunktion neu veröffentlichen.
- **Erinnerung:** `calendar_events.reminder_minutes` (0, 10, 60, 1440, leer = keine), Feld „Erinnerung“ im Termin unter „Wiederholung“. Sie gehört zur ganzen Serie; beim Ändern nur eines Tages steht sie deshalb nicht im Formular.
  Ganztägig gibt es zwei Zeiten: 1440 = am Vortag um 18 Uhr, alles andere = am selben Tag um 8 Uhr (`calendar/data/reminder.ts`, dieselbe Regel wie `push_remind_at` in 0029). Beim Umschalten auf „Ganztägig“ und zurück bleibt die Wahl.
  Termine von früher haben das Feld nicht; Öffnen und Speichern ohne Änderung schreibt es nicht nach (Test).
- **Neues aus dem Haushalt** merkt sich die Datenbank beim Speichern (Trigger, nur Nummern) und verschickt es nach 3 bis 8 Minuten gesammelt. Der Text entsteht erst beim Verschicken mit den Rechten der empfangenden Person.
- **Einstellungen:** Der Schalter „Termine“ gilt für Überblick und Erinnerungen. Ist der Überblick aus, bleiben nur „Termine“ und „Neues aus dem Haushalt“ stehen, weil die übrigen dann nichts bewirken. Die Ruhezeit hält nur Neues zurück.
- **Haushalt in der Adresse:** Meldungen aus `now.ts` nennen ihn als `haushalt=<id>`. `shared/push/HouseholdGate.tsx` (im App-Rahmen) wechselt zuerst, gleicht ab (höchstens 8 Sekunden, wenn der
  Eintrag noch fehlt, sonst 1), nimmt den Zusatz aus der Adresse und zeigt erst dann die Seite. Fehlt der Eintrag weiter, kommt ein Hinweis. Ein unbekannter Haushalt ändert nichts. Fällt der genannte Tag einer Serie aus, öffnet der Kalender ihren nächsten.

### Was ist neu und Einführung (Block I, 2027-01-01, Plan in VISION 6.13)
- Code in `shared/welcome/`. Merker im eigenen Profil (`settings.layout`: `newsSeen`, `newsHint`, `introDone`), gilt also auf allen Geräten des Kontos. Keine DB-Änderung.
- **Neue Ausgabe:** oben in `EDITIONS` (`news.ts`) eintragen, höchstens drei Punkte, `id` = Tag des Hochladens (bei der ersten Ausgabe auch `INTRO_FROM`), Texte in `de.ts`. Nur für Spürbares. `module` und `write` blenden Punkte für alle aus, die nichts damit anfangen können.
- Die Karte (`NewsCard`) steht auf der Startseite, bis die Ausgabe angesehen oder ausgeblendet ist. Beim Bearbeiten der Startseite bleibt sie blass stehen, damit das Raster nicht verrutscht. Konten sehen nur Ausgaben nach ihrem ersten Tag.
  Verpasste Ausgaben stehen in den Einstellungen (die letzten fünf).
- Die Einführung (`Intro.tsx`) kommt von selbst nur bei Konten ab `INTRO_FROM`, nur auf der Startseite und erst nach dem Beitritt. Solange sie offen ist, sind alle Meldungen unsichtbar (`globals.css`); eigene Fehler zeigt sie selbst. Zurück-Taste und Esc blättern eine Seite zurück, erst auf der ersten schließen sie; in den Einstellungen schließt Zurück sie sofort.
  Als Alter des Kontos zählt nur ein Profil vom Server (`accountCreated`), nie das Ersatzprofil nach einem gescheiterten ersten Abgleich.
  Welche Seiten sie hat, steht beim Öffnen fest. Wer auf iPhone oder iPad installiert, ohne sie zu beenden, bekommt den Rest in der installierten App.
- `shared/pwa/install.ts` fängt das Installieren-Angebot des Browsers ab (nur Handy und Tablet). Dadurch erscheint Chromes eigener Hinweis am unteren Rand dort nicht mehr; installieren geht über die Einführung und weiter über das Browsermenü.

## 5. Wichtige Entscheidungen

| # | Entscheidung | Begründung |
|---|---|---|
| E1 | Eigenes Postgres-Schema `homebase` statt `public` | Supabase-Projekt „meine-apps“ soll später weitere Apps aufnehmen; saubere Trennung. **Muss in Supabase unter API-Einstellungen → „Exposed schemas“ freigegeben werden.** Der Supabase-Client in `shared/supabase` wird mit `db: { schema: 'homebase' }` erzeugt, sonst sucht er die Tabellen in `public`. |
| E2 | Hilfsfunktionen für Rechte im nicht freigegebenen Schema `homebase_private` | Sie laufen mit erhöhten Rechten (SECURITY DEFINER) und dürfen deshalb nicht über die API aufrufbar sein. |
| E3 | HashRouter | GitHub Pages kennt keine Unterseiten; Hash-Adressen funktionieren beim Neuladen, offline und ohne 404-Trick. |
| E4 | Supabase-Auth mit **PKCE-Flow** | Der ältere „implicit“-Flow schreibt Tokens in den `#`-Teil der Adresse und würde mit dem HashRouter kollidieren (z. B. beim Passwort-Zurücksetzen). PKCE nutzt `?code=…`. |
| E5 | Local first mit Dexie + eine generische Sync-Engine | Vorgabe; siehe `docs/SYNC.md`. |
| E6 | Server stempelt jede Änderung mit eigener Uhrzeit (`server_updated_at`) | Das Herunterladen „seit dem letzten Sync“ darf nicht von falsch gehenden Geräte-Uhren abhängen. |
| E7 | Bekannte Artikel bekommen eine **feste ID aus Haushalt + Name** (UUID v5) | Legen zwei Geräte offline „Milch“ an, entsteht dieselbe ID – beim Sync wird zusammengeführt statt verdoppelt. Einzige Ausnahme von `crypto.randomUUID()`. |
| E8 | Geldbeträge als ganze Cent (`integer`) | Keine Rundungsfehler. |
| E9 | Kein Hard Delete durch die App, nur `deleted_at` | Andere Geräte müssen vom Löschen erfahren; Rückgängig ist leicht. Echtes Löschen nur bei „Konto löschen“. |
| E10 | Texte zentral in `i18n/de.ts`, Formatierung über `Intl` mit `de-DE` | Weitere Sprachen später ohne Umbau. |
| E11 | Module per Lazy Loading | Schneller Start auf dem Handy. |
| E12 | Service-Worker-Update mit Nachfrage („Neue Version verfügbar – aktualisieren“) | Kein unbemerkter Wechsel mitten in einer Eingabe. |
| E13 | Persönlicher Haushalt wird von der App beim ersten Login angelegt (feste ID), nicht per Trigger auf `auth.users` | `auth.users` teilen sich alle Apps im Supabase-Projekt; siehe `DATENBANK.md` Abschnitt 3. |

---

## 5a. PWA und GitHub Pages (Unterpfad `/homebase/`)

| Punkt | Umsetzung |
|---|---|
| Vite | `base: '/homebase/'` |
| Routing | HashRouter, damit Neuladen auf Unterseiten nie 404 ergibt |
| Manifest | `name`/`short_name` „Homebase“, `start_url: '/homebase/'`, `scope: '/homebase/'`, `display: 'standalone'`, `theme_color`/`background_color` aus dem Designsystem, `lang: 'de'` |
| Icons | 192, 512, 512 „maskable“, Apple-Touch-Icon 180, Favicon. Pfade relativ zu `base`, damit sie unter `/homebase/` gefunden werden |
| Service Worker | von vite-plugin-pwa erzeugt, Scope `/homebase/`. Precache aller App-Dateien (JS, CSS, Schrift, Icons, `index.html`) → **die App startet vollständig offline**. Supabase-Anfragen werden **nicht** vom Service Worker zwischengespeichert, das erledigt Dexie. `clientsClaim: true`: schon beim allerersten Besuch übernimmt der Service Worker sofort (sonst ginge offline erst nach einmal Neuladen alles – in Phase 1a beim Testen aufgefallen) |
| Update | `registerType: 'prompt'` → Hinweis „Neue Version verfügbar – aktualisieren“ |
| Persistenter Speicher | beim ersten Start nach dem Login `navigator.storage.persist()` anfragen (wo unterstützt), damit der Browser die lokalen Daten nicht bei Platzmangel löscht |
| iPhone | Hinweis „Zum Home-Bildschirm hinzufügen“, wenn die Seite in Safari nicht installiert geöffnet wird |

---

## 6. Fehlerbehandlung

- Alle Fehler laufen durch `shared/errors/` und werden in **verständliche deutsche Meldungen** übersetzt
  (z. B. „Keine Verbindung – deine Änderung ist gespeichert und wird später übertragen.“).
- Netzwerkfehler beim Sync sind **kein** Fehler für den Nutzer, solange die Daten lokal sicher sind;
  sie erscheinen nur als Sync-Status (Symbol + Text). Erst wiederholte, echte Fehler (z. B. abgelehnt
  durch RLS) werden deutlich angezeigt.
- Eine React-Fehlergrenze je Modul verhindert, dass ein fehlerhaftes Modul die ganze App lahmlegt.

---

## 7. Sicherheit (Kurzfassung, Details in DATENBANK.md)

- Im Frontend nur Projekt-URL und publishable key (`.env`, nicht im Git). Der Service-Role-Key kommt nie ins Projekt.
- RLS auf jeder Tabelle; zentrale Rechte-Funktionen; Advisors nach jeder Datenbankphase prüfen.
- Login per E-Mail + Passwort; nach Anlegen des eigenen Kontos Registrierung abschalten.
- Sensible Module (Finanzplaner) standardmäßig `visibility = 'private'`.
- **Passwort ändern, andere Geräte abmelden** (`shared/auth/password.ts`, Einstellungen → Konto): Das bisherige Passwort prüft ein kurzlebiger
  zweiter Client (`createTemporaryClient`), nie der normale. Eine Anmeldung dort würde die Sitzung des Geräts ersetzen. Danach `updateUser` und
  `signOut({ scope: 'others' })`. Vorher fragt `getUser` den Server, weil `signOut` eine ungültige Sitzung verschweigt. Andere Geräte behalten ihre
  lokalen Daten und gleichen nach höchstens etwa 1 Stunde nicht mehr ab.
- **Passwort vergessen** (`shared/auth/passwordReset.ts`, Seite `/passwort-vergessen`, auch angemeldet über „Passwort ändern“, dann nur für das eigene Konto):
  - Adresse → Code aus der E-Mail → nur mit Zwei-Faktor deren Code → neues Passwort. Alles im vorläufigen Client ohne Speicher; erst wenn das
    Passwort gilt, bekommt das Gerät die Sitzung. Lokale Daten werden dabei nie gelöscht. Danach `signOut({ scope: 'others' })`.
  - Die Antwort ist immer dieselbe, egal ob es das Konto gibt, auch bei Serverfehlern (gemeldet wird nur, was mit dem Konto nichts zu tun hat: keine Verbindung, zu viele Anfragen, ungültige Eingabe).
  - Das Gerät merkt sich 15 Minuten lang Adresse, Zeitpunkt und „Code benutzt“ (`homebase.passwordReset`), damit iOS beim Wechsel ins Postfach nichts
    verliert. Code und Passwort werden nie gespeichert. Abmelden löscht auch das.
  - Geht die Antwort beim Speichern verloren, behauptet die App nichts, sondern bittet, noch einmal zu speichern; „gleiches Passwort“ zählt dann als geklappt.
  - Meldet sich inzwischen in einem anderen Tab ein anderes Konto an, bleibt dessen Anmeldung (`checkDevice`).
  - Versand, Texte und Einstellungen: EINRICHTUNG.md 2.6. Ohne eigenes Postfach kommt bei Mitgliedern nichts an.
- **Zwei-Faktor-Anmeldung** (`shared/auth/secondFactor.ts`, Einstellungen → Konto, freiwillig je Konto; den Code verlangt der Server, `0022`):
  - Anmelden läuft in einem vorläufigen Client ohne Speicher. Erst nach dem richtigen Code bekommt das Gerät die Sitzung (`startSignIn`).
    Bei mehreren Authenticator-Apps wird der Code bei jeder probiert.
  - Eine gespeicherte Sitzung ohne Code (`needsCode`) zählt wie eine abgelaufene: Daten bleiben, App bleibt benutzbar, Bitte um neue Anmeldung.
    Lehnt der Server mit `second_factor_required` ab (auf einem anderen Gerät eingeschaltet), fragt `refreshSession` erst mit
    `getUser` nach (nur das entfernt eine beendete Sitzung sofort) und erneuert sonst. Danach bittet die App um eine neue Anmeldung.
  - Vor dem Hochladen und Löschen von Fotos fragt `assertSecondFactor` den Server: Ohne Code löscht der Speicher still nichts, der Auftrag wäre
    sonst verloren.
  - Geht beim Einschalten die Antwort verloren, sieht die App nach, ob der Faktor schon gilt, statt „fehlgeschlagen“ zu melden.
  - Einrichten und Entfernen verlangen das Passwort. Abgebrochenes Einrichten zählt nirgends und wird weggeräumt.
  - Handy verloren und keine zweite App: Der Projektinhaber entfernt den Faktor in Supabase (Authentication → Users), nachdem er die Person erkannt hat.
- **Content-Security-Policy** (`csp.ts`, `<meta>` nur im Build): Skripte nur aus der App (Inline-Skript in `index.html` per Prüfsumme, wird beim Bauen
  berechnet), Verbindungen nur zur App und zum Supabase-Projekt (https und wss), Bilder App/`blob:`/`data:`. zod läuft deshalb mit `jitless`
  (`shared/lib/zodSetup.ts`). **Wer etwas von einer fremden Adresse laden will, muss `csp.ts` erweitern**, und das fällt nur in `npm run preview` auf,
  nicht in `npm run dev`. Grenze: Schutz vor dem Einbetten in fremde Seiten (`frame-ancestors`) geht bei GitHub Pages nicht.

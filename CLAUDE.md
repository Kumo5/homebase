# HOMEBASE – Haushaltsmanagement-PWA

Einstieg für jede neue Sitzung. Der vollständige Auftrag steht in `PROJEKTAUFTRAG.txt`. Lies ihn, bevor
du eine neue Phase beginnst.

## Aktueller Stand
- Phase 0 (Analyse und Gesamtplan): abgeschlossen.
- Phase 1a (Gerüst): abgeschlossen (Design, Navigation, Einstellungen, PWA).
- Phase 1b (Daten): abgeschlossen und vom Nutzer bestätigt (2026-12-13). Enthalten: Migrationen `0001_grundlagen`,
  `0002_fundament`, `0003_ids_schuetzen` (angewendet), Rechte-Test `supabase/tests/rechte.sql` (28 Prüfungen), echtes Anmelden mit
  Seitenschutz (ganze App nur mit Login), lokale Datenbank je Konto (Dexie), Sync-Engine mit Tests,
  Haushalt beim ersten Login, Sync-Symbol, Einstellungen → Synchronisation und Konto (Abmelden).
- Supabase ist eingerichtet: Schema `homebase` freigegeben, Adressen (5173, 4173, kumo5.github.io) eingetragen,
  Konto des Nutzers angelegt, **Registrierung gesperrt** (gilt für das ganze Projekt „meine-apps“).
- Advisor-Warnung „Leaked Password Protection“ ist bewusst akzeptiert (Free Plan, siehe `DATENBANK.md`).
- Phase 2 (Veröffentlichen): abgeschlossen (2026-12-13). App online unter `https://kumo5.github.io/homebase/`,
  öffentliches Repo `Kumo5/homebase`, `.github/workflows/deploy.yml` (Push auf `main` → Tests, Build, GitHub Pages),
  Supabase-Werte als **Actions-Variables** (nicht Secrets, sind öffentlich), `navigator.storage.persist()` nach dem Login,
  Site URL in Supabase umgestellt. Vom Nutzer getestet: installiert und Offline-Start auf PC (Firefox, an die Taskleiste
  geheftet), Android (Samsung, Chrome) und iPad (Safari, Home-Bildschirm); danach weiterhin genau ein Haushalt.
  Git-Adresse des Projekts: `268394882+Kumo5@users.noreply.github.com`. **Jeder Push = Veröffentlichung → nur nach Rückfrage.**
  Hochladen klappt per Bash: `GCM_INTERACTIVE=never GIT_TERMINAL_PROMPT=0 timeout 60 git push origin main` (Anmeldung über den Git Credential Manager).
  Claudes eingebauter Browser startet auf github.io keinen Service Worker; Offline-Tests deshalb im echten Browser.
  Ist sein Fenster ausgeblendet, laufen dort keine CSS-Animationen zu Ende → geschlossene Dialoge/Blätter bleiben
  scheinbar hängen. Das ist kein App-Fehler; Dialoge dann im sichtbaren Fenster oder im echten Browser prüfen.
- **Phase 3a (Einkauf im Kern): abgeschlossen** (2026-12-13, Nutzer hat nach Korrektur alles auf dem Handy bestätigt).
  Migration `0004_einkauf` angewendet, Katalog in `src/shared/catalog/`, Modul `src/modules/shopping/`,
  `LOCAL_DB_VERSION` = 2, Upload-Reihenfolge per `references` + `checkUploadOrder`. Korrektur nach Nutzertest:
  Kategorie-Speichern (`shopping/data/entryForm.ts`), `PageHeader` bricht um, `main` hat `overflow-x-clip`.
  Entscheidungen: privat = eigener Haushalt (Einkauf ohne `visibility`), globale Suche ab Phase 4/5, nur JSON-Export.
- **Phase 3b (Bedienung & Ordnung): begonnen, HIER WEITERMACHEN** (Stand 2026-12-13 abends, Zwischen-Commit, nicht hochgeladen).
  Plan vom Nutzer freigegeben (2026-12-13), Phasen jetzt **3b → 3c → 3d** (Inhalt: `docs/VISION.md` Roadmap ist noch
  auf altem Stand → beim Abschluss von 3b anpassen):
  - **3b:** (3) Übersicht aller Listen als Blatt (ersetzt Chip-Reihe auf Handy/Tablet, PC-Spalte bleibt) + mehrere
    Listen auswählen/löschen mit Rückgängig · (4) Einträge auswählen (Auswahlkreise statt Abhak-Kästchen) + gemeinsam
    entfernen · (5) Kategorien-Verwaltung (`?ansicht=kategorien`: anlegen, umbenennen, Symbol, sortieren, löschen →
    Artikel/offene Einträge nach „Sonstiges“, „Sonstiges“ nicht löschbar, Rückgängig) · (6) Artikel umbenennen im
    Bearbeiten-Blatt + erster Buchstabe groß beim Anlegen (nur wenn erstes Wort ganz klein, „iPhone“ bleibt; bestehende
    Artikel nicht automatisch ändern) · (8) Drag & Drop („Reihenfolge ändern“-Modus, nur am Griff ⠿ 44 px, Tastatur
    geht; Kategorien und Artikel innerhalb der Kategorie; **eine Reihenfolge für den ganzen Haushalt**, pro Geschäft
    evtl. in 3c) · (9) Kategorie-Symbole aus ~40 Vorlagen (Feld `icon` gibt es schon).
  - **3c:** Geschäfte verwalten + Geschäft je Eintrag + Filter, alle bekannten Artikel verwalten, Dashboard-Kachel,
    JSON-Export → danach 1–2 Wochen Praxistest.
  - **3d:** Bilder (Supabase Storage, privater Bucket wie `DATENBANK.md` §6): Fotos für Artikel (Wunsch 10), eigene
    Kategorie-Bilder (Rest von 9). Eigenen Plan vorlegen.
  - **Freigegeben:** Pakete `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities` (noch NICHT installiert;
    kein `@dnd-kit/modifiers` → senkrechte Begrenzung selbst als Modifier). **Jede Namensänderung erlaubt** (ersetzt
    die alte Regel „nur kleine Korrekturen“): gleicher `name_key` → nur `name` ändern; sonst Umzug.
  - **Migration `0005_einkauf_reihenfolge` ist geschrieben, aber NICHT angewendet.** Nutzer hat sie gesehen und will
    „Probelauf + Anwenden“ freigeben → **vor dem Ausführen trotzdem kurz bestätigen lassen.** Ablauf: Probelauf
    (begin; 0005; `supabase/tests/rechte.sql` jetzt 48 Prüfungen, 43–48 neu; rollback) → bei Erfolg `apply_migration` →
    Advisors. Inhalt: `items.sort_order` (null = nach Namen), `merged_into`/`merged_at` + Trigger
    `items_zusammenfuehren` (`homebase_private.items_merge_guard`): Fassung mit anderem `merged_at` als der Server
    kann einen Umzug nicht rückgängig machen; umgezogen ⇒ gelöscht; Wiederbeleben nur mit bekanntem `merged_at`.
  - **Umbenennen-Konzept (noch nicht programmiert):**
    - Katalog `renameItem`: Ziel = Artikel mit neuem `name_key` (fehlt → anlegen mit Kategorie, Favorit, sort_order,
      use_count; vorhanden/gelöscht → wiederbeleben, `merged_at` behalten; Favorit = ODER). Alter Artikel:
      `merged_into` = Ziel, `merged_at` = jetzt, `deleted_at` = jetzt. `name_key` lokal nie per `updateRow` ändern.
    - `rememberItem` für einen lokal umgezogenen Artikel (Gerät kennt den Umzug) → bewusst wiederbeleben
      (`merged_into` null, `merged_at` behalten), nicht umleiten („Milch“ nach „Hafermilch“ bleibt möglich).
    - Shopping `repairMergedEntries` (idempotent, läuft nach Umbenennen und per Hook, wenn Einträge auf umgezogene
      Artikel zeigen): `merged_into`-Kette bis zum aktiven Artikel folgen (Zyklus-/Tiefenschutz), Eintrag umhängen;
      gibt es in derselben Liste schon einen offenen Eintrag des Ziels → zusammenlegen, Gewinner **deterministisch**
      = kleinstes (created_at, id) (beide Geräte entscheiden gleich), Menge/Notiz übernehmen, falls dem Gewinner fehlend.
      Künftige Module mit `item_id` (Vorrat) brauchen dieselbe Reparatur.
    - FakeServer (`src/shared/sync/testing/fakeServer.ts`) braucht eine Option für Tabellen-Regeln (Guard), die den
      Trigger nachbildet.
  - **Sync-Tests (Nutzerwunsch):** Offline-Gerät legt mit altem Namen Eintrag an bzw. ändert Eintrag, während anderes
    Gerät umbenennt → nach Abgleich nichts verloren, keine Duplikate, keine verwaisten Einträge. **Zusätzlich Ketten:**
    „Toilettenpaier“ → „Toilettenpapier“ → „Klopapier“, während ein anderes Gerät offline noch den ersten Namen nutzt.
    Außerdem: Wiederbeleben mit bekanntem Umzug; älteres Gerät ohne neue Spalten.
  - Bekannt: Item-Einstellungen (Kategorie/Favorit), die ein Offline-Gerät während eines Umzugs am alten Artikel
    ändert, gehen am toten Artikel verloren (Einträge sind sicher) → dem Nutzer offen sagen.
  - Nächste Schritte: 0005 bestätigen lassen + anwenden → Pakete installieren → Katalog-Logik + Tests (Umbenennen,
    Reparatur, Reihenfolge, Großschreibung) → Oberfläche → alles selbst durchspielen (auch 360 px) → Prüfagent →
    Doku → Commit → Rückfrage vor Push → kurze Rest-Checkliste.
- `date-fns` ist freigegeben, aber noch nicht installiert (erst wenn eine Phase es braucht).
- Neue Sync-Tabelle eines Moduls: im Manifest `syncTables` angeben und `LOCAL_DB_VERSION` in
  `src/shared/db/database.ts` um 1 erhöhen.
- Bekannt: `npm audit` meldet 4 mittlere Schwachstellen in `glob`/`minimatch` innerhalb von `workbox-build`
  (nur Build-Werkzeug von vite-plugin-pwa, landet nicht in der App). Behebung nur per Downgrade → bei Updates erneut prüfen.
- Umgebung: Wird `node` in einer Claude-Sitzung nicht gefunden, `C:\Program Files\nodejs` vor den PATH setzen.
  `.claude/launch.json` startet dev (5173) und preview (4173) mit vollem Node-Pfad.

## Nutzer und Arbeitsweise
- Nutzer ist Programmier-Anfänger → Entscheidungen kurz und verständlich **auf Deutsch** erklären.
- Phasenweise arbeiten. Vor jeder Phase einen Plan zeigen (Dateien, Pakete, DB-Änderungen, Auswirkungen).
  Nach jeder Phase: selbst testen, Doku aktualisieren, Git-Commit, Testanleitung geben, **auf OK warten**.
- **Vorher fragen** bei: Pakete installieren, DB-Tabellen anlegen/ändern, zu GitHub hochladen, Dateien löschen.
- Einfach vor clever. Funktionierende Module nicht ohne Grund umbauen. Unklar → nachfragen.
- Vor dem Abliefern prüft ein unabhängiger Prüfagent das Ergebnis gegen Auftrag und Regeln.

## Festgelegte Entscheidungen (Phase 0)
| Thema | Entscheidung |
|---|---|
| Supabase-Projekt | `meine-apps`, Ref `wjaefsxhantlwhcxauwh`, eu-west-1, Free Plan |
| DB-Schema | eigenes Schema **`homebase`** (Projekt soll später weitere Apps enthalten); Hilfsfunktionen in `homebase_private` |
| ⚠️ Erinnerung | Nutzer in Phase 1 daran erinnern: Schema `homebase` unter *Data API → Exposed schemas* freigeben |
| Advisor-Warnung | `public.rls_auto_enable()` → `revoke execute … from public, anon, authenticated` in der **ersten Migration** (freigegeben) |
| Auto-RLS | Der Event-Trigger des Projekts wirkt nur auf `public` → RLS in jeder Migration ausdrücklich einschalten |
| GitHub-Repo | `homebase` → Vite `base: '/homebase/'` |
| Routing | **HashRouter** (`…/homebase/#/einkauf`) |
| Auth | E-Mail + Passwort, supabase-js mit `flowType: 'pkce'` (verträgt sich mit HashRouter), Client mit `db: { schema: 'homebase' }` |
| Haushalt | App legt ihn beim ersten Login an (feste UUID-v5-ID), **kein** Trigger auf `auth.users` (wird von allen Apps geteilt) |
| Sync-Upload | Upsert mit Rückgabe (fehlende Zeilen = Konflikt verloren → protokollieren); `created_by` nie hochladen |
| Design | **Variante A „Salbei“** mit den Akzentfarben aus A, Schrift Figtree (selbst gehostet) → `docs/DESIGN.md` |

## Stack
React + TypeScript (strict) + Vite · Tailwind + shadcn/ui + lucide-react · React Router (Hash) · Dexie ·
vite-plugin-pwa · Supabase · zod · date-fns · Recharts (ab Finanzen) · Vitest · GitHub Pages/Actions.

## Befehle
| Befehl | Zweck |
|---|---|
| `npm install` | Abhängigkeiten installieren |
| `npm run dev` | Entwicklung → http://localhost:5173/homebase/ (ohne Service Worker) |
| `npm run build` | Typprüfung + Produktions-Build nach `dist/` (muss fehlerfrei sein) |
| `npm run preview` | gebaute Version → http://localhost:4173/homebase/ (mit Service Worker, installierbar) |
| `npm test` | Vitest (Logik-Tests) |
| `npm run typecheck` | nur TypeScript-Prüfung (ESLint bewusst weggelassen) |
| `npm run icons` | App-Icons aus `public/logo.svg` neu erzeugen (Ergebnis wird eingecheckt) |
| `npx shadcn add <name>` | weitere shadcn-Bausteine nach `src/shared/ui/` (danach Größen auf 44 px prüfen) |

## Ordnerstruktur (Kurzform, Details in `docs/ARCHITEKTUR.md`)
```
src/app/        App.tsx (Routen), modules.ts (Modul-Registry), layout/, pages/ (Mehr, 404), auth/, dev/ (Designübersicht)
src/shared/     ui, modules, theme, pwa, i18n, errors, auth, lib · ab 1b: db, sync, supabase, household · später: search, catalog, files
src/styles/     tokens.css (Design-Tokens), globals.css
src/modules/<m>/ index.ts (Manifest) · api.ts · pages · components · hooks · data · schemas.ts
supabase/migrations/  nummerierte SQL-Dateien
docs/           VISION · ARCHITEKTUR · DATENBANK · SYNC · DESIGN · EINRICHTUNG · design-vorschau.html
```

## Wichtige Regeln im Code
- Oberfläche liest/schreibt **nur lokal** (Dexie). Supabase nur über `shared/sync`, `shared/auth`, `shared/files`.
- Jede synchronisierte Tabelle: `id, household_id, created_by, created_at, updated_at, deleted_at, server_updated_at`
  (+ `visibility` bei persönlichen Daten). Soft Delete. RLS nach Vorlage in `docs/DATENBANK.md`.
  Ausnahmen (begründet in `DATENBANK.md` Abschnitt 2): `households` ohne `household_id`, `profiles` ohne
  `household_id`/`created_by`/`deleted_at`.
- Module importieren voneinander nur `api.ts`. `shared/` importiert nie aus `modules/`.
- Alle Texte in `src/shared/i18n/de.ts`; Formatierung de-DE, Euro, Geld in Cent.
- Keine festen Farbwerte im Code, nur Design-Tokens.
- Nie den Service-Role-Key ins Projekt. `.env` ist in `.gitignore`.
- Nach jeder DB-Phase: Supabase-Advisors (Sicherheit + Performance) prüfen und beheben.

## Antworten des Nutzers nach Phase 0 (2026-12-11)
1. Phase 1 wird aufgeteilt: **1a Gerüst** → Pause/OK → **1b Daten/Sync**.
2. E-Mail-Bestätigung bleibt **an**; der Nutzer legt sein Konto am PC an.
3. Abmelden löscht die lokalen Daten (mit Warnung bei nicht übertragenen Änderungen): einverstanden.
4. Schrift **Figtree** selbst gehostet (`@fontsource-variable/figtree`).
5. Pausieren des Free Plans ist in Ordnung.
6. Zusatzpakete `fake-indexeddb`, `uuid`, `sonner` sind freigegeben. Die vollständige Liste muss trotzdem im Phase-Plan gezeigt werden.
7. GitHub-Benutzername: **Kumo5** → App-Adresse `https://kumo5.github.io/homebase/`.

Node.js v26.15.0 / npm 11.21 installiert (Phase 1a geprüft).

## Familie und eigener Bereich (Wunsch des Nutzers, 2026-12-13) – gilt ab Phase 3 für jedes Modul
Später (Einladungen in Phase 7) teilen sich Familienmitglieder **einen gemeinsamen Haushalt**: alle tragen ein, alle
sehen alles. Zusätzlich behält **jede Person einen eigenen Bereich**, den die anderen nicht sehen: den eigenen
(persönlichen) Haushalt und/oder private Einträge (`visibility = 'private'`). Für jedes Modul heißt das:
- Nie annehmen, dass es nur einen Haushalt gibt: Jede Zeile hat `household_id`, jede lokale Abfrage filtert nach dem
  aktiven Haushalt, Verweise (z. B. Eintrag → Artikel) bleiben im selben Haushalt.
- Im Plan jedes Moduls festlegen und begründen: Was ist gemeinsam, was kann privat sein, was gehört einer Person
  (z. B. „erledigt von“, Favoriten)? Nichts Privates darf über Umwege sichtbar werden (Vorschläge, Suche, Dashboard, Zähler).
- Rechte-Test `supabase/tests/rechte.sql` je neuer Tabelle erweitern, sobald es private Zeilen gibt: „privat bleibt privat“.
- Details und offene Punkte für Phase 7: `docs/VISION.md` Abschnitt 1a.

Für spätere Phasen vorgemerkt: Teilen einzelner Listen mit bestimmten Personen ist vorerst über mehrere Haushalte
gelöst, Teilen pro Liste eventuell später nachrüsten. Phase 7,
Verhalten von „Konto löschen“ bei gemeinsamen Daten. Phase 9, wie Einkäufe automatisch in die Finanzen
einfließen, obwohl die Liste keine Preise kennt (Vorschlag in `VISION.md`).

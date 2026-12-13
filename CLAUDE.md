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
- **Phase 2 (Veröffentlichen): in Arbeit.** Öffentliches Repo `Kumo5/homebase`, `.github/workflows/deploy.yml`
  (Push auf `main` → Tests, Build, GitHub Pages), Supabase-Werte als **Actions-Variables** (nicht Secrets, sind öffentlich),
  `navigator.storage.persist()` nach dem Login. Git-Adresse des Projekts: `268394882+Kumo5@users.noreply.github.com`
  (Commits vor dem ersten Push umgeschrieben). Jeder spätere Push = Veröffentlichung → nur nach Rückfrage.
  Offen: Repo anlegen/Pages/Variables (Nutzer), erster Push, danach **Site URL in Supabase umstellen**, Tests auf PC/Android/iPhone.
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

Für spätere Phasen vorgemerkt: Phase 3, Umbenennen bekannter Artikel (Vorschlag in `DATENBANK.md`). Phase 7,
Verhalten von „Konto löschen“ bei gemeinsamen Daten. Phase 9, wie Einkäufe automatisch in die Finanzen
einfließen, obwohl die Liste keine Preise kennt (Vorschlag in `VISION.md`).

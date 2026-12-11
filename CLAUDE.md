# HOMEBASE – Haushaltsmanagement-PWA

Einstieg für jede neue Sitzung. Der vollständige Auftrag steht in `PROJEKTAUFTRAG.txt`. Lies ihn, bevor
du eine neue Phase beginnst.

## Aktueller Stand
- **Phase 0 (Analyse und Gesamtplan): abgeschlossen**, wartet auf OK des Nutzers.
- **Nächste Phase: 1 – Fundament** (Vorschlag: aufgeteilt in 1a Gerüst / 1b Daten, siehe `docs/VISION.md`).
- Es gibt noch **keinen Code** und **keine Datenbanktabellen**.
- Node.js fehlte in Phase 0 auf dem PC. Vor Phase 1 prüfen: `node --version` (erwartet v26 LTS).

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

## Befehle (gelten ab Phase 1)
| Befehl | Zweck |
|---|---|
| `npm install` | Abhängigkeiten installieren |
| `npm run dev` | lokal starten → http://localhost:5173/homebase/ |
| `npm run build` | Produktions-Build (muss fehlerfrei sein) |
| `npm run test` | Vitest |
| `npm run lint` | Typprüfung / Lint |

## Ordnerstruktur (Kurzform, Details in `docs/ARCHITEKTUR.md`)
```
src/app/        App-Rahmen, Routen, Layout, Modul-Registry
src/shared/     ui, db (Dexie), sync, supabase, auth, household, validation, errors, i18n, search, catalog, lib
src/styles/     tokens.css (Design-Tokens), globals.css
src/modules/<m>/ index.ts (Manifest) · api.ts · pages · components · hooks · data · schemas.ts
supabase/migrations/  nummerierte SQL-Dateien
docs/           VISION · ARCHITEKTUR · DATENBANK · SYNC · DESIGN · EINRICHTUNG · design-vorschau.html
```

## Wichtige Regeln im Code
- Oberfläche liest/schreibt **nur lokal** (Dexie). Supabase nur über `shared/sync`, `shared/auth`, `shared/files`.
- Jede synchronisierte Tabelle: `id, household_id, created_by, created_at, updated_at, deleted_at, server_updated_at`
  (+ `visibility` bei persönlichen Daten). Soft Delete. RLS nach Vorlage in `docs/DATENBANK.md`.
- Module importieren voneinander nur `api.ts`. `shared/` importiert nie aus `modules/`.
- Alle Texte in `src/shared/i18n/de.ts`; Formatierung de-DE, Euro, Geld in Cent.
- Keine festen Farbwerte im Code, nur Design-Tokens.
- Nie den Service-Role-Key ins Projekt. `.env` ist in `.gitignore`.
- Nach jeder DB-Phase: Supabase-Advisors (Sicherheit + Performance) prüfen und beheben.

## Offene Fragen an den Nutzer (vor Phase 1 klären)
1. Phase 1 in **1a (Gerüst)** und **1b (Daten/Sync)** aufteilen, mit Halt dazwischen? (Vorschlag: ja)
2. **E-Mail-Bestätigung** bei der Registrierung: an lassen (sicherer, braucht korrekte Redirect-URL und
   funktionierenden Mailversand) oder für das einmalige Anlegen deines Kontos aus? (Vorschlag: an lassen)
3. **Abmelden** löscht die lokalen Daten auf dem Gerät (nach Warnung, wenn noch etwas nicht übertragen
   ist). Einverstanden? (Vorschlag: ja)
4. **Schrift Figtree selbst hosten** (ein zusätzliches kleines Paket `@fontsource-variable/figtree`) oder
   ohne Zusatzpaket die Systemschrift nutzen? (Vorschlag: Figtree)
5. **Pakete für Phase 1** (Liste wird im Phase-1-Plan gezeigt), zusätzlich zum Stack: `fake-indexeddb` (Tests),
   `uuid` (für die festen Artikel-IDs, UUID v5), `sonner` (Toasts, gehört zu shadcn/ui).
6. **Free Plan pausiert** nach 7 Tagen ohne Nutzung → ist dir das bewusst/recht? (Lösung: Restore im Dashboard)
7. Dein **GitHub-Benutzername** (wird erst in Phase 2 gebraucht).

Für spätere Phasen vorgemerkt: Phase 3, Umbenennen bekannter Artikel (Vorschlag in `DATENBANK.md`). Phase 7,
Verhalten von „Konto löschen“ bei gemeinsamen Daten. Phase 9, wie Einkäufe automatisch in die Finanzen
einfließen, obwohl die Liste keine Preise kennt (Vorschlag in `VISION.md`).

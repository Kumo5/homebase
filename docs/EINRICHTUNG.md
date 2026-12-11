# Einrichtung (Anleitung für dich)

Diese Anleitung wächst mit jeder Phase. Abschnitte, die noch nicht gebraucht werden, sind markiert.
Supabase ändert die Namen von Menüpunkten gelegentlich. Steht etwas nicht genau so da, suche nach
dem fett geschriebenen Begriff.

---

## 1. Werkzeuge auf dem PC

### Node.js (nötig ab Phase 1)
- Version: **aktuelle LTS-Version, Node.js 26.x** (Stand Dezember 2026). Immer „LTS“ wählen, nicht „Current“.
- Weg 1: https://nodejs.org/de/download → LTS, Windows, x64, **Windows-Installer (.msi)** →
  alles auf Standard lassen („Add to PATH“ bleibt an), Haken bei **„Tools for Native Modules“ nicht** setzen.
- Weg 2: in PowerShell `winget install OpenJS.NodeJS.LTS`
- Danach die Claude-App (bzw. jedes offene Terminal) **komplett neu starten**.
- Prüfen: `node --version` zeigt `v26.…`, `npm --version` zeigt eine Versionsnummer.

### Git
Ist installiert (2.56). Für Phase 2 kommt ein GitHub-Konto dazu.

---

## 2. Supabase einrichten

### 2.1 Schema „homebase“ freigeben ⚠️ (Phase 1, nachdem die erste Migration angewendet ist)
Ohne diesen Schritt kann die App ihre Tabellen nicht erreichen (Fehler „schema must be one of …“).
1. Supabase-Dashboard → Projekt **meine-apps**.
2. **Project Settings → Data API** (oder **Integrations → Data API → Settings**).
3. Bei **Exposed schemas** zusätzlich `homebase` auswählen. `public` bleibt drin.
4. **Speichern.**
Das Schema `homebase_private` wird **nicht** freigegeben.

### 2.2 Projekt-URL und Schlüssel in die App eintragen (Phase 1)
1. Dashboard → **Project Settings → API Keys** (bzw. **Connect**).
2. Kopiere die **Project URL** und den **publishable key** (beginnt mit `sb_publishable_…`;
   ältere Projekte: „anon public“).
3. Im Projektordner die Datei `.env.example` kopieren und als `.env` speichern, dann eintragen:
   ```
   VITE_SUPABASE_URL=https://….supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…
   ```
4. **Niemals** den `service_role`-/`secret`-Schlüssel eintragen oder weitergeben.
   Die `.env` wird nicht zu GitHub hochgeladen (steht in `.gitignore`).

### 2.3 Login-Einstellungen (Phase 1/2)
Dashboard → **Authentication**:
- **Sign In / Providers → Email**: aktiv lassen. Magic Link wird von der App nicht genutzt.
- **URL Configuration**:
  - **Site URL**: lokal zunächst `http://localhost:5173/homebase/`, ab Phase 2 `https://<github-name>.github.io/homebase/`
  - **Redirect URLs**: beide Adressen eintragen.
- E-Mail-Bestätigung: siehe offene Frage in `CLAUDE.md`. Der eingebaute E-Mail-Versand im Free Plan
  schafft nur wenige Mails pro Stunde.
- Hinweis zu Links in E-Mails (Bestätigen, Passwort zurücksetzen): Sie funktionieren nur im **selben
  Browser**, in dem du sie angefordert hast. Auf dem iPhone hat die installierte App einen eigenen Speicher,
  getrennt von Safari. Lege dein Konto deshalb am besten **am PC** an und bestätige es auch dort.

### 2.4 Registrierung sperren 🔒 (direkt nachdem du dein eigenes Konto angelegt hast)
1. Dashboard → **Authentication → Sign In / Providers** (bzw. **Settings**).
2. **Allow new users to sign up** ausschalten → **Speichern**.
3. Test: In der App mit einer anderen E-Mail registrieren. Das muss jetzt fehlschlagen.
⚠️ Diese Sperre gilt für das **ganze** Supabase-Projekt „meine-apps“, also auch für spätere andere Apps
darin. Wenn eine andere App später offene Registrierung braucht, besprechen wir das dann.
Spätere Mitglieder kommen nur per Einladung (Phase 7).

### 2.5 Wichtig zum Free Plan
- **Pausieren nach 7 Tagen ohne Nutzung:** Supabase pausiert kostenlose Projekte, wenn eine Woche lang
  niemand darauf zugreift. HOMEBASE funktioniert dann weiter offline, synchronisiert aber nicht mehr.
  Lösung: im Dashboard auf **Restore project** klicken. Wer die App regelmäßig nutzt, ist davon nicht betroffen.
- **Keine Sicherungen, die du selbst herunterladen kannst:** Nutze regelmäßig den JSON-Export der App (ab Phase 3).
- Speicher: 500 MB Datenbank, 1 GB Dateien.

---

## 3. Lokal starten (ab Phase 1)
```powershell
npm install
npm run dev
```
Dann im Browser `http://localhost:5173/homebase/` öffnen. Weitere Befehle stehen in `CLAUDE.md`.

## 4. Veröffentlichen (ab Phase 2)
Kommt in Phase 2: GitHub-Repository `homebase`, automatisches Veröffentlichen bei jedem Push auf `main`.

## 5. App installieren (ab Phase 2)
- **Android (Chrome):** Seite öffnen → Menü ⋮ → **App installieren**.
- **Windows 11 (Chrome/Edge):** Installieren-Symbol rechts in der Adressleiste.
- **iPhone/iPad (Safari):** Teilen-Symbol → **Zum Home-Bildschirm**.
  ⚠️ **Auf dem iPhone unbedingt so installieren.** Safari kann gespeicherte Daten von Webseiten, die nicht
  installiert sind, nach einigen Wochen ohne Nutzung löschen. Die Daten liegen zwar zusätzlich in Supabase,
  aber noch nicht übertragene Änderungen wären weg. Die App zeigt auf dem iPhone einen entsprechenden Hinweis.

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

**Falls `npm` in PowerShell nicht startet** und eine rote Meldung erscheint wie
„… npm.ps1 kann nicht geladen werden, da die Ausführung von Skripts auf diesem System deaktiviert ist“:
Windows blockiert in PowerShell standardmäßig Skripte, und `npm` ist dort ein kleines Skript. Einmalig
in PowerShell ausführen (ohne Administratorrechte, gilt nur für dein Benutzerkonto):
```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```
Die Frage mit **J** (bzw. **Y**) bestätigen, PowerShell schließen und neu öffnen. `RemoteSigned` erlaubt
Skripte von deinem eigenen PC und verlangt für heruntergeladene Skripte eine Signatur. Das ist die übliche
Einstellung für Entwickler. Alternative ohne Änderung: in der **Eingabeaufforderung (cmd)** arbeiten
oder `npm.cmd` statt `npm` tippen.

### Git
Ist installiert (2.56). Das GitHub-Konto (Kumo5) ist eingerichtet, siehe Abschnitt 4.

---

## 2. Supabase einrichten

### 2.1 Schema „homebase“ freigeben ✅ (erledigt in Phase 1b)
Ohne diesen Schritt kann die App ihre Tabellen nicht erreichen (Fehler „schema must be one of …“).
1. Supabase-Dashboard → Projekt **meine-apps**.
2. **Project Settings → Data API** (oder **Integrations → Data API → Settings**).
3. Bei **Exposed schemas** zusätzlich `homebase` auswählen. `public` bleibt drin.
4. **Speichern.**
Das Schema `homebase_private` wird **nicht** freigegeben.

### 2.2 Projekt-URL und Schlüssel in die App eintragen ✅ (erledigt in Phase 1b)
Auf diesem PC ist die Datei `.env` schon angelegt. Die Schritte brauchst du nur auf einem anderen PC
oder wenn du den Projektordner neu herunterlädst.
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

### 2.3 Login-Einstellungen ✅ (erledigt in Phase 1b, Site URL in Phase 2 umgestellt)
Dashboard → **Authentication**:
- **Sign In / Providers → Email**: aktiv lassen. Magic Link wird von der App nicht genutzt.
- **URL Configuration**:
  - **Site URL**: `https://kumo5.github.io/homebase/` (seit Phase 2; vorher `http://localhost:5173/homebase/`).
    Lokales Testen klappt trotzdem, weil die App beim Registrieren ihre eigene Adresse mitschickt.
  - **Redirect URLs**: `http://localhost:5173/homebase/`, `http://localhost:4173/homebase/` und
    `https://kumo5.github.io/homebase/` (alle drei sind eingetragen).
- E-Mail-Bestätigung: bleibt **eingeschaltet** (entschieden nach Phase 0). Der eingebaute E-Mail-Versand im Free Plan
  schafft nur wenige Mails pro Stunde.
- Hinweis zu Links in E-Mails (Bestätigen): Sie funktionieren nur im **selben
  Browser**, in dem du sie angefordert hast. Auf dem iPhone hat die installierte App einen eigenen Speicher,
  getrennt von Safari. Lege dein Konto deshalb am besten **am PC** an und bestätige es auch dort.

### 2.4 Registrierung sperren 🔒 ✅ (erledigt in Phase 1b)
1. Dashboard → **Authentication → Sign In / Providers** (bzw. **Settings**).
2. **Allow new users to sign up** ausschalten → **Speichern**.
3. Test: In der App mit einer anderen E-Mail registrieren. Das muss jetzt fehlschlagen.
⚠️ Diese Sperre gilt für das **ganze** Supabase-Projekt „meine-apps“, also auch für spätere andere Apps
darin. Wenn eine andere App später offene Registrierung braucht, besprechen wir das dann.
Spätere Mitglieder kommen nur per Einladung (Phase 7).

### 2.4a Ein Konto im Dashboard löschen (z. B. nach einem Tippfehler beim Registrieren)
**Fall 1: Du hast dich mit diesem Konto noch nie in Homebase angemeldet** (z. B. E-Mail-Adresse vertippt,
Konto nie bestätigt). Dann gibt es dazu noch keine Homebase-Daten. Löschen geht direkt:
Dashboard → **Authentication → Users** → beim Nutzer auf **⋯** → **Delete user**.

**Fall 2: Du hast dich mit dem Konto schon in Homebase angemeldet.** Dann lösche es **in der App**:
**Einstellungen → Konto → Konto löschen**. Im Dashboard schlägt das Löschen mit einer Meldung wie
„violates foreign key constraint households_created_by_fkey“ fehl. Das ist **Absicht**: So verschwinden nie
stillschweigend Daten, die auch anderen gehören.

⚠️ Das lässt sich **nicht rückgängig** machen und gilt für alle Apps im Projekt „meine-apps“.

### 2.5 Wichtig zum Free Plan
- **Pausieren nach 7 Tagen ohne Nutzung:** Supabase pausiert kostenlose Projekte, wenn eine Woche lang
  niemand darauf zugreift. Homebase funktioniert dann weiter offline, synchronisiert aber nicht mehr.
  Lösung: im Dashboard auf **Restore project** klicken. Wer die App regelmäßig nutzt, ist davon nicht betroffen.
- **Keine Sicherungen, die du selbst herunterladen kannst:** Nutze regelmäßig „Daten exportieren“ in der App, am besten mit Fotos.
- Speicher: 500 MB Datenbank, 1 GB Dateien.
- **Schutz vor bekannten Passwörtern** (*Prevent use of leaked passwords*) ist im Free Plan gesperrt. Der
  Sicherheits-Advisor zeigt deshalb dauerhaft eine Warnung; sie ist bewusst akzeptiert (`DATENBANK.md`).

### 2.6 Postfach für „Passwort vergessen“ (Block J, 2026-12-29)
Supabase verschickt ohne eigenes Postfach nur E-Mails an das Supabase-Team. Deshalb bekommt Homebase eine eigene Gmail-Adresse,
die für nichts anderes benutzt wird. **Adresse und Passwort stehen nur bei Google und in Supabase**, nie in diesem Projekt
(das Repo ist öffentlich) und nie im Chat.

**A) Gmail**
1. Neues Google-Konto anlegen, neutrale Adresse, eigenes langes Passwort.
2. Im Google-Konto unter **Sicherheit**: Bestätigung in zwei Schritten einschalten, Wiederherstellungs-Adresse eintragen,
   Ersatzcodes ausdrucken.
3. `https://myaccount.google.com/apppasswords` öffnen, Namen „Homebase“ eingeben → **Erstellen**. Google zeigt 16 Zeichen an, nur einmal.

**B) Supabase, Versand** (Projekt „meine-apps“ → **Authentication → Emails → SMTP Settings**, dort **Enable custom SMTP**)

| Feld | Wert |
|---|---|
| Sender email | die neue Gmail-Adresse |
| Sender name | Homebase |
| Host | `smtp.gmail.com` |
| Port | `465` |
| Username | die neue Gmail-Adresse |
| Password | die 16 Zeichen, ohne Leerzeichen |

**C) Supabase, Code** (**Authentication → Sign In / Providers → Email**): **Email OTP Length** `8`, **Email OTP Expiration** `900` (= 15 Minuten).

Unter **Authentication → Rate Limits** nachsehen: **Rate limit for sending emails** soll auf `30` pro Stunde stehen (Vorgabe nach Schritt B).

**D) Supabase, Texte** (**Authentication → Emails → Templates**; jeweils Betreff und Inhalt ersetzen, erst nach B möglich)

*Reset password*, Betreff: `Homebase: Dein Code für ein neues Passwort`
```html
<h2>Dein Code für ein neues Passwort</h2>
<p>Tippe diesen Code in der App ein:</p>
<p style="font-size:28px;letter-spacing:4px"><strong>{{ .Token }}</strong></p>
<p>Er gilt 15 Minuten und nur einmal.</p>
<p>Du hast nichts angefordert? Dann ignoriere diese E-Mail, dein Passwort bleibt gleich. Gib den Code nie weiter.</p>
```

*Magic link* (nutzt die App nicht, die E-Mail lässt sich aber von außen auslösen), Betreff: `Homebase: Bitte ignorieren`
```html
<p>Jemand wollte sich mit dieser Adresse ohne Passwort bei Homebase anmelden. Das bietet die App nicht an.</p>
<p>Du musst nichts tun, dein Konto ist unverändert.</p>
```

*Password changed* (Bereich **Security**, dort einschalten), Betreff: `Homebase: Dein Passwort wurde geändert`
```html
<p>Das Passwort für dein Homebase-Konto wurde gerade geändert.</p>
<p>Warst du das? Dann musst du nichts tun.</p>
<p>Warst du es nicht? Öffne Homebase, tippe auf „Passwort vergessen?“, setze ein neues Passwort und sag der Person Bescheid, die Homebase verwaltet.</p>
```
In den Texten steht absichtlich kein Link: Er würde auf dem iPad in Safari statt in der App öffnen, und Betrüger ahmen solche Links gern nach.

**Vor dem ersten Hochladen testen** (nur mit einem Testkonto): im Projektordner `npm run build`, danach `npm run preview`, dann
`http://localhost:4173/homebase/` öffnen. Diese Fassung spricht mit dem echten Supabase, ist aber nur auf diesem PC zu sehen.

**Gut zu wissen**
- Das Postfach gilt für das ganze Projekt „meine-apps“, also auch für spätere andere Apps.
- Wer das Google-Passwort ändert, macht das App-Passwort ungültig: neues erstellen und in Supabase eintragen.
- Google löscht Konten nach 2 Jahren ohne Anmeldung. Einmal im Jahr anmelden.
- Verschickte Codes liegen im Ordner „Gesendet“. Wer in dieses Postfach kommt, kann Passwörter zurücksetzen (außer bei Zwei-Faktor). Deshalb gut schützen.
- Höchstens 30 E-Mails pro Stunde für alle zusammen, je Adresse eine pro Minute.
- Die App kann aus Sicherheitsgründen nicht sagen, ob die E-Mail wirklich rausging. Kommt nichts an: **Logs → Auth** in Supabase ansehen.
- Der Code geht an die Adresse des Kontos. Jedes Mitglied soll sie einmal prüfen: **Einstellungen → Konto → „Angemeldet als“**.

---

## 3. Lokal starten
Alle Befehle im Projektordner `C:\PROJEKTE\einkaufsapp` in PowerShell ausführen
(z. B. im Explorer in den Ordner gehen, in die Adresszeile `powershell` tippen, Enter).
Einmalig nach dem Herunterladen bzw. wenn sich Pakete geändert haben: `npm install`.

Es gibt **zwei Arten**, die App lokal zu starten:

### 3a. Zum Anschauen und Entwickeln: `npm run dev`
```powershell
npm run dev
```
- Browser öffnen: **http://localhost:5173/homebase/**
- Änderungen am Code erscheinen sofort.
- **Ohne Service Worker:** Installieren und Offline funktionieren hier absichtlich nicht. Das gilt auch für
  den Offline-Modus in den Entwicklertools: Die Anzeige „Offline“ am Sync-Symbol lässt sich hier prüfen,
  aber **nicht neu laden**, denn ohne Service Worker findet der Browser die App dann nicht. Den echten
  Offline-Start testest du mit `npm run preview` (3b) oder mit der veröffentlichten App.
- Nur hier gibt es in der Seitenleiste (Handy: „Alle“) die **Designübersicht** mit allen Bausteinen auf einen Blick.
- Beenden: im PowerShell-Fenster **Strg + C**.

### 3b. Wie die echte App (installieren, offline): `npm run build` + `npm run preview`
```powershell
npm run build
```
```powershell
npm run preview
```
- `build` prüft den Code und baut die fertige App in den Ordner `dist/`. Am Ende muss
  „✓ built“ stehen und keine Fehlermeldung.
- `preview` startet die gebaute Version: **http://localhost:4173/homebase/**
- Hier läuft der **Service Worker**. Die App ist installierbar und startet offline.
- Nach jeder Code-Änderung erneut `npm run build` ausführen, sonst zeigt `preview` den alten Stand.

**Installieren unter Windows (Chrome oder Edge):**
1. `npm run preview` läuft, **http://localhost:4173/homebase/** in Chrome oder Edge öffnen.
2. Kurz warten, bis unten die Meldung „Homebase funktioniert jetzt auch ohne Internet.“ erscheint
   (nur beim allerersten Öffnen. Wer schon einmal getestet hat, sieht sie nicht mehr, das ist in Ordnung).
3. Rechts in der Adressleiste auf das Symbol **„App installieren“** klicken (Bildschirm mit Pfeil),
   dann **Installieren**. Homebase öffnet sich in einem eigenen Fenster und steht im Startmenü.

**Offline testen:**
1. Im PowerShell-Fenster mit `npm run preview` **Strg + C** drücken. Damit ist der Server weg, und es ist
   so, als gäbe es kein Internet.
2. Die installierte Homebase-App schließen und neu öffnen (oder im Browser-Tab **F5** drücken).
3. Erwartung: Die App startet trotzdem vollständig. Start, „Alle“, Einstellungen (Zahnrad) und Anmelden lassen sich öffnen.
   Alternativ in Chrome: **F12 → Reiter „Network“ / „Netzwerk“ → „Offline“** auswählen und neu laden.

**„Neue Version“-Hinweis testen (optional):**
1. Installierte App einmal öffnen, dann wieder schließen.
2. In `src/shared/i18n/de.ts` einen sichtbaren Text ändern, z. B. bei `'dashboard.empty.title'` hinten ` (Test)` anhängen und speichern.
3. Im PowerShell-Fenster **Strg + C**, dann `npm run build` und `npm run preview` erneut ausführen.
4. App öffnen. Nach wenigen Sekunden erscheint unten „Neue Version verfügbar“. Auf **Aktualisieren** klicken, dann steht „(Test)“ in der Überschrift.
5. Die Änderung in `de.ts` wieder rückgängig machen.

**Aufräumen nach dem Test:** Eine lokal installierte Test-App gilt nur für `localhost:4173`. Für den Alltag
nutzt du die veröffentlichte Version von `https://kumo5.github.io/homebase/`. Die Test-App kannst du im
Fenster über ⋮ → **Deinstallieren** entfernen.

**Handy:** Auf dem Handy installierst du immer die veröffentlichte App (https), nicht die lokale Version
(Service Worker brauchen eine sichere Verbindung). Die Handy-Ansicht einer lokalen Version kannst du in
Chrome am PC prüfen: **F12 → Symbol „Geräte-Symbolleiste“ (Strg + Umschalt + M)**
→ oben ein Handy wie „Galaxy S20“ wählen.

## 4. Veröffentlichen (GitHub Pages)
Die App liegt unter **https://kumo5.github.io/homebase/**. Der Code liegt im öffentlichen Repository
**github.com/Kumo5/homebase**. Öffentlich ist nötig, weil GitHub Pages im kostenlosen Konto nur damit geht.
Geheimes ist nicht darin: Die `.env` wird nie hochgeladen, und der publishable key ist dafür gedacht, in der
App sichtbar zu sein. Deine Daten schützen Login und Zugriffsregeln (RLS) der Datenbank.

### 4.1 So wird veröffentlicht
Bei jedem Hochladen (Push) auf `main` startet GitHub automatisch den Ablauf
`.github/workflows/deploy.yml`: Pakete installieren → Tests → Typprüfung und Build → veröffentlichen.
- Fortschritt: Repository → Reiter **Actions** → „Veröffentlichen“. Grüner Haken = online (nach 1–3 Minuten).
- Roter Kreis = etwas ist fehlgeschlagen. Die **bisherige Version bleibt online**. Auf den Lauf klicken, der
  rote Schritt zeigt den Grund.
- Von Hand neu starten: Actions → „Veröffentlichen“ → **Run workflow**.
- Geöffnete oder installierte Apps zeigen danach „Neue Version verfügbar“ → **Aktualisieren**.

### 4.2 Einmalige Einrichtung ✅ (erledigt in Phase 2)
Steht hier zum Nachschlagen, falls das Repository einmal neu angelegt werden muss.
1. **Repository anlegen:** github.com → oben rechts **+** → **New repository**.
   Name `homebase`, **Public**, **kein** README, keine .gitignore, keine Lizenz → **Create repository**.
2. **Pages einschalten:** Repository → **Settings** → links **Pages** → bei **Source** „**GitHub Actions**“ wählen.
3. **Supabase-Werte eintragen:** Repository → **Settings** → links **Secrets and variables → Actions** →
   Reiter **Variables** → **New repository variable**, zweimal:
   - Name `VITE_SUPABASE_URL`, Wert wie in deiner `.env`
   - Name `VITE_SUPABASE_PUBLISHABLE_KEY`, Wert wie in deiner `.env` (beginnt mit `sb_publishable_`)
   Niemals den geheimen Schlüssel (`sb_secret_…`/service_role) eintragen. Der Ablauf bricht dann absichtlich ab.
   Werden die Variables erst nach dem Hochladen eingetragen: Actions → „Veröffentlichen“ → **Run workflow**.
4. **Hochladen:** im Projektordner
   ```powershell
   git remote add origin https://github.com/Kumo5/homebase.git
   ```
   ```powershell
   git push -u origin main
   ```
   Beim ersten Mal öffnet sich ein Fenster zur GitHub-Anmeldung („Sign in with your browser“), danach merkt
   sich Windows die Anmeldung. Wichtig: Den Befehl in einem **richtigen Terminal** ausführen (PowerShell oder
   der Terminal-Bereich der Claude-App). Aus Claudes Hintergrund-Befehlen heraus erscheint das Anmeldefenster nicht.
5. **Supabase:** Authentication → URL Configuration → **Site URL** auf `https://kumo5.github.io/homebase/`.

**Falls die Pages-Seite in Schritt 2 noch keine Auswahl anbietet** (bei einem leeren Repository möglich): erst
hochladen (Schritt 4), dann Source auf „GitHub Actions“ stellen und unter **Actions** den fehlgeschlagenen
Lauf mit **Re-run all jobs** neu starten.

### 4.3 Git-Adresse
Commits tragen die anonyme GitHub-Adresse `268394882+Kumo5@users.noreply.github.com` (für dieses Projekt
eingestellt mit `git config user.email`), damit deine echte E-Mail-Adresse im öffentlichen Repository
nicht sichtbar ist.

## 5. App installieren
Adresse: **https://kumo5.github.io/homebase/**. Danach einmal anmelden. Die App bittet den Browser dabei,
ihre Daten dauerhaft zu behalten (Firefox fragt eventuell nach → erlauben).
- **Android (Chrome):** Seite öffnen → Menü ⋮ → **App installieren**.
- **Windows 11 (Chrome/Edge):** Installieren-Symbol rechts in der Adressleiste.
- **Windows 11 (Firefox):** Seite an die Taskleiste heften (in Phase 2 so getestet, Offline-Start klappt).
- **iPhone/iPad (Safari):** Teilen-Symbol → **Zum Home-Bildschirm**.
  ⚠️ **Auf dem iPhone unbedingt so installieren.** Safari kann gespeicherte Daten von Webseiten, die nicht
  installiert sind, nach einigen Wochen ohne Nutzung löschen. Die Daten liegen zwar zusätzlich in Supabase,
  aber noch nicht übertragene Änderungen wären weg. Die App zeigt auf dem iPhone einen entsprechenden Hinweis.

## 5a. Für Eingeladene: beitreten und installieren
Diesen Abschnitt kannst du Familienmitgliedern so weitergeben.

1. **Link im richtigen Browser öffnen.** Tipp den Einladungslink lange an → „Kopieren“ und füge ihn in die
   Adresszeile ein:
   - **Android:** in **Chrome**.
   - **iPhone/iPad:** in **Safari**.

   Nicht im Fenster öffnen, das WhatsApp, Signal oder eine Mail-App selbst anzeigt: Dort lässt sich Homebase
   nicht installieren, und die Anmeldung landet nicht in der App.
2. **Konto anlegen** („Neues Konto anlegen“): Name, E-Mail zweimal, Passwort (mindestens 10 Zeichen). Wer schon
   ein Konto hat, tippt auf „Ich habe schon ein Konto“ und meldet sich an. Danach bist du direkt im Haushalt.
   Ohne Link geht es auch: anmelden → Einstellungen → Mitglieder → „Einladungscode eingeben“.
3. **Installieren** (im selben Browser, angemeldet):
   - **Android (Chrome):** Menü ⋮ → **App installieren** (oder „Zum Startbildschirm hinzufügen“).
   - **iPhone/iPad (Safari):** Teilen-Symbol (Quadrat mit Pfeil) → **Zum Home-Bildschirm**.
     ⚠️ Auf dem iPhone unbedingt installieren, sonst kann Safari die Daten nach einigen Wochen löschen.
4. **Ab jetzt** Homebase über das neue Symbol auf dem Startbildschirm öffnen. Bei der ersten Öffnung
   einmal anmelden.

Hinweise:
- Ein Einladungslink gilt nur einmal und nur bis zum angezeigten Datum. Abgelaufen oder schon benutzt → um eine
  neue Einladung bitten.
- Auf dem iPhone fragt die installierte App noch einmal nach der Anmeldung. Das ist normal: Sie hat eigene
  Anmeldedaten, getrennt von Safari.
- Als **Gast** kann man alles ansehen, aber nichts ändern.

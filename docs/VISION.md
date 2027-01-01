# Vision, Module und Roadmap

**Homebase** ist die digitale Zentrale für den privaten Haushalt: Einkauf, Vorräte, Essen, Aufgaben,
Termine, Finanzen und Notizen an einem Ort. Die App ist offline nutzbar, auf allen
Geräten synchron und später gemeinsam mit anderen Haushaltsmitgliedern nutzbar.

**Vorrang:** Zuverlässigkeit · keine Datenverluste · Datenschutz · Offline-Fähigkeit · einfache Bedienung.
Zusatzfunktionen kommen erst danach. Externe Integrationen sind nie Voraussetzung für Grundfunktionen.

---

## 1. Module

| Nr. | Modul | Ordner | Prio | Phase | Navigation (Handy, Vorgabe; Leiste selbst belegbar) | Offline |
|---|---|---|---|---|---|---|
| 1 | Dashboard | `dashboard` | A | 3 (Grundversion), wächst mit | unten: Start | voll |
| 2 | Einkauf | `shopping` | A | 3 | unten | voll |
| 3 | Vorrat | `pantry` | B | 4 | über „Alle“ | voll |
| 4 | Aufgaben und Putzplan | `tasks` | B | 5 | unten | voll |
| 5 | Kalender | `calendar` | B | 6 | unten | voll |
| 6 | Rezepte und Essensplan | `recipes` | C | 8 | über „Alle“ | voll |
| 7 | Finanz- und Budgetplaner | `finance` | C | 9 | über „Alle“ | voll |
| 8 | Verträge und Rechnungen | – | – | – | geht im Finanzplaner auf (Feld „kündbar bis“) | – |
| 9 | Dokumente | – | – | – | entfällt (Wunsch 2026-12-23: keine Datei-Uploads) | – |
| 10 | Haushalt und Mitglieder | `household` | B (Datenmodell A) | 1 (Datenmodell), 7 (Einladungen) | über „Alle“ | lesen |
| 11 | Notizen und Wissen | `notes` | B | 5 | über „Alle“ | voll |
| 12 | Einstellungen und Push | `settings` | A / E | 1 (Grundlagen), 11 (Push) | Zahnrad auf Start (Handy), Seitenleiste (iPad/PC) | voll |

Bis ein Modul gebaut ist, erscheint es nicht in der Navigation. Es gibt keine leeren „Bald verfügbar“-Seiten.

## 1a. Gemeinsamer Haushalt und eigener Bereich (Wunsch des Nutzers, 2026-12-13)

**Ziel:** Familienmitglieder haben später einen **gemeinsamen Haushalt** mit dem Nutzer. Darin tragen alle ein
und sehen alles. Zusätzlich behält **jede Person ihren eigenen Bereich**, den die anderen nicht sehen:
- den **eigenen Haushalt** (den persönlichen Haushalt hat jedes Konto schon seit Phase 1b; er bleibt bestehen,
  auch wenn man einem Familienhaushalt beitritt), und/oder
- **private Einträge** im gemeinsamen Haushalt (`visibility = 'private'`, nur die anlegende Person sieht sie).

Die Einladungen kommen erst in **Phase 7**. Damit dann nichts umgebaut werden muss, gilt **ab Phase 3 für jedes Modul**:
1. Alle Daten gehören zu genau einem Haushalt (`household_id`). Die Oberfläche zeigt immer den **aktiven Haushalt**
   und filtert lokal danach. Kein Code nimmt an, dass es nur einen Haushalt gibt.
2. Jeder Modul-Plan legt fest: was gemeinsam ist, was privat sein kann und was einer Person gehört
   (z. B. „abgehakt von“, „erledigt von“, Favoriten). Die Wahl wird im Plan begründet.
3. Private Inhalte dürfen auch **nicht über Umwege** sichtbar werden: Artikelvorschläge, Suche, Dashboard-Kacheln,
   Zähler, Export eines gemeinsamen Haushalts.
4. Sobald eine Tabelle private Zeilen haben kann, prüft der Rechte-Test „privat bleibt privat“.

**Festgelegt je Modul:**
- **Einkauf (Phase 3, entschieden 2026-12-13):** Der private Bereich ist der **eigene Haushalt**. Im
  Familienhaushalt ist beim Einkauf alles gemeinsam (Listen, Einträge, bekannte Artikel, Favoriten, Kategorien,
  Geschäfte). Die Einkaufstabellen haben deshalb keine Spalte `visibility`. So kann nichts Privates über die
  Artikelvorschläge sichtbar werden.
- **Teilen einzelner Listen mit bestimmten Personen:** vorerst über mehrere Haushalte gelöst (z. B. ein eigener
  Haushalt mit genau diesen Personen). Teilen pro Liste kann eventuell später nachgerüstet werden.

**Stand nach Phase 7** (abgeschlossen 2026-12-22): Haushalt wechseln, Abgleich aller Haushalte, Rollen und „Konto
löschen“ sind gebaut. Offen geblieben:
- Eine gemeinsame Ansicht mehrerer Haushalte (z. B. im Dashboard) gibt es nicht.
- Gelöst in Phase 5a: „gemeinsam → nur für mich“ ist ein Umzug auf eine private Kopie (`SYNC.md` 4b).
- **Aufgaben (Phase 5a):** gemeinsam, auf Wunsch je Aufgabe „Nur für mich“. Zuständig und „erledigt von“ verweisen auf die
  Mitgliedschaft. Die Kachel zeigt eigenes Privates nur der Person selbst.
- **Notizen (Phase 5c):** neue stehen auf „Nur für mich“, umschaltbar beim Anlegen.
- **Kategorien und Putzplan (Phase 5b):** Kategorien gehören dem Haushalt, alle sehen ihre Namen (die App weist darauf hin).
  „Reihum“ gibt es nur bei gemeinsamen Aufgaben.

## 2. Abhängigkeiten

```
                  Fundament (Auth, Haushalt, Rechte, Dexie, Sync, Design, PWA)
                                         │
              ┌──────────────────────────┼───────────────────────────┐
              ▼                          ▼                           ▼
   shared/catalog (bekannte Artikel,   Wiederholungs-Logik        Dateien (Storage)
   Kategorien, Geschäfte)              (shared/recurrence)         (shared/files)
     │        │         │                │         │                 │
     ▼        ▼         ▼                ▼         ▼                 ▼
  Einkauf ◄─ Vorrat   Rezepte ──►    Aufgaben ─► Kalender        (nur Bilder)
     ▲         ▲         │  (Zutaten → Einkauf,      ▲   ▲
     │         │         │   abzüglich Vorrat)       │   └── Finanzplaner (Abbuchungen, „kündbar bis“)
     └─────────┴─────────┴───────────────────────────┘ Essensplan

  Startseite, Kalender, globale Suche, „Schnell hinzufügen“ und Push fragen alle Module über deren Manifest
  (Abschnitt 6.1), ohne feste Abhängigkeit.
```

Pfeil „A ◄─ B“ heißt: B benutzt A (über `api.ts`).
- **Vorrat** → Einkauf: Mindestbestand unterschritten → Eintrag auf die Einkaufsliste.
- **Rezepte** → Vorrat + Einkauf: Zutaten abzüglich Vorrat auf die Einkaufsliste.
- **Finanzplaner:** keine Verbindung zum Einkauf (Wunsch 2026-12-23, ersetzt die Vorgabe im Auftrag). Nach „Einkauf abschließen“
  fragt die App nicht nach einem Betrag.
- **Kalender** ← Aufgaben, Putzplan, Finanzplaner, Essensplan: zeigt deren Einträge an (keine Kopien).

## 3. Gemeinsame Funktionen

| Funktion | Ab Phase | Umsetzung |
|---|---|---|
| Globale Suche | 6c, wächst mit | lokal in Dexie, einfache Textsuche; Module liefern Suchanbieter. Im Einkauf sucht das Eingabefeld selbst |
| „Schnell hinzufügen“ auf der Startseite | 6c | Einkauf, Aufgabe, Termin, Notiz |
| Monatliche Erinnerung an den Export | 6c | Hinweis auf der Startseite (6.6) |
| Export / Backup | 3c (nur JSON-Export), Import mit 6c | JSON-Export aller Daten des aktiven Haushalts; Import, der nur hinzufügt (6.6) |
| Konto löschen | 7 (bevor weitere Mitglieder dazukommen) | doppelte Bestätigung, Edge Function |
| Benachrichtigungsübersicht | 6 | soll entfallen (Vorschlag, siehe 6.2) |
| Push-Benachrichtigungen | 11 | ganz und je Art abschaltbar (6.5) |

---

## 4. Roadmap

Nach jeder Phase: anhalten, Zusammenfassung, Testanleitung, Commit, auf OK warten.

| Phase | Inhalt | Ergebnis |
|---|---|---|
| **0** ✅ | Analyse und Gesamtplan | diese Dokumente |
| **1a** ✅ | Gerüst: Projekt, Designsystem, Navigation, Einstellungen, Login-Oberfläche, PWA | lokal startbar, installierbar, offline |
| **1b** ✅ | Daten: Migrationen, Haushalt, RLS, Login gegen Supabase, Dexie, Sync-Engine mit Tests | Anmelden, Daten auf allen Geräten gleich |
| **1** (gesamt) | Fundament: Projekt aufsetzen, Designsystem, App-Gerüst mit Navigation, Login, automatischer Haushalt, Haushalts-RLS, Sync-Engine mit Tests, PWA-Grundlage | leere, aber vollständige App, die man lokal starten, anmelden und offline öffnen kann |
| **2** ✅ | Veröffentlichung: GitHub-Repo `homebase`, Actions, Pages, Installation auf Handy und PC prüfen | App unter `https://kumo5.github.io/homebase/`, installiert und offline getestet auf PC, Android, iPad |
| **3a** ✅ | Einkauf im Kern: Listen, Einträge (Menge, Einheit, Notiz, Schnelleingabe), Vorschläge, Favoriten, Kategorien (vorbelegt), Einkaufsmodus | Einkaufen funktioniert → Pause/OK (abgeschlossen 2026-12-13 nach Korrektur und Nutzertest) |
| **3b** ✅ | Bedienung & Ordnung: Übersicht aller Listen (Blatt), mehrere Listen löschen, Einträge auswählen und gemeinsam entfernen, Kategorien verwalten (anlegen, umbenennen, ~50 Symbole, sortieren, löschen → „Sonstiges“), Artikel umbenennen (Umzug, offline-sicher), Großschreibung beim Anlegen, Reihenfolge per Drag & Drop (eine für den ganzen Haushalt) | abgeschlossen 2026-12-14 |
| **3c** ✅ | Geschäfte verwalten + Geschäft je Eintrag + Filter, alle bekannten Artikel verwalten, **Prioritäten** (eigene, am Eintrag, Filter im Einkaufsmodus; Abschnitt 4a), Dashboard-Grundversion, JSON-Export | erste nutzbare Version → Praxistest (abgeschlossen 2026-12-15) |
| **3d** ✅ | Bilder (Supabase Storage, privater Bucket): Fotos für Artikel, eigene Kategorie-Bilder, Vergrößern per eigenem Knopf; danach Einkauf-Kachel Variante B (Listen direkt auf der Startseite) | abgeschlossen 2026-12-16, **Phase 3 fertig** |
| **4** ✅ | Vorrat: 4a Lagerorte, Posten, Ablaufdatum, Kachel · 4b Mindestbestand → Einkaufsliste, Einbuchen · 4c Lagerorte wie Listen, Suche, Sortierung, Auswahl, Teilmengen, fehlende Menge · 4d Mehrzahl, Bearbeiten-Blatt wie im Einkauf, Verbrauch, Weggeworfen, Gesamtbild, Haltbarkeit, Kachel mit Lagerorten · Korrektur Nachkaufen | abgeschlossen 2026-12-20, **Phase 4 fertig** |
| **5** ✅ | 5a Aufgaben (fällig, Wiederholung, zuständig, privat) · 5b Kategorien, Putzplan mit Bereichen, „ab Erledigung“, reihum · Umbau: Reiter To-dos/Putzplan, Suche · 5c Notizen (Markdown, Abhak-Listen, Stichwörter, angeheftet) | abgeschlossen 2026-12-22, Handy-Checkliste für 5b, Umbau und 5c beim Nutzer |
| **5d** | Kleiner Schritt: Einstellungen in Gruppen, Begrüßung mit Namen, Tabellen in Notizen (6.7) | als Nächstes |
| **6** | Kalender: 6a Termine, Agenda, Kachel „Heute und morgen“ · 6b Woche, Monat, Aufgaben, Putzplan, Feiertage · 6c globale Suche, „Schnell hinzufügen“, Export-Erinnerung (6.2, 6.6) | |
| **7** ✅ | Haushaltsmitglieder: 7a mehrere Haushalte + Wechseln · 7b/7c Einladungen, Rollen · 7d Realtime · 7e Konto löschen (vor Phase 5 gebaut) | gemeinsamer Familienhaushalt + eigener Bereich je Person (Abschnitt 1a); abgeschlossen 2026-12-22 |
| **9** | Finanz- und Budgetplaner (6.3); kommt vor Phase 8, die Nummern bleiben, weil andere Dokumente darauf verweisen | |
| **8** | Rezepte und Essensplan (6.4) | |
| **11** | Push-Benachrichtigungen (6.5) | |
| ~~10~~ | Dokumente: entfällt | |
| offen | Kalender-Sync, Barcode-Datenbank, Wetter: nur auf ausdrücklichen Wunsch | |

Die Reihenfolge ab Phase 4 kann sich ändern.

### 4a. Prioritäten im Einkauf (Wunsch 2026-12-14, umgesetzt in 3c)
**Umgesetzt wie unten beschrieben** (Plan vom Nutzer bestätigt). Ergänzungen: „!Milch“ in der Schnelleingabe macht
den Eintrag dringend (auch einen, der schon auf der Liste steht); mehrere Einträge auf einmal per „Auswählen →
Priorität“; Wichtigkeit ergibt sich aus der Reihenfolge (vor „Normal“ = fällt auf mit farbigem Rand, danach =
kleiner Hinweis, „Normal“ zeigt nichts); keine Umsortierung nach Priorität. Der Prioritätsfilter gilt nur im
Einkaufsmodus, der Geschäftsfilter in Liste und Einkaufsmodus (UND-verknüpft); Einträge ohne Geschäft sind immer sichtbar.
**Wunsch:** Prioritäten anlegen, umbenennen, löschen (z. B. „Dringend“, „Normal“, „Optional“), Einträgen zuweisen,
dringende Einträge fallen auf (Farbe/Symbol), im Einkaufsmodus nach Priorität filtern (alle oder nur bestimmte).

**Einschätzung (Vorschlag, wird im 3c-Plan bestätigt):**
- **Am Eintrag, nicht am Produkt.** Dringlichkeit hängt von der Situation ab: Milch ist heute dringend, nächste
  Woche normal. Am Produkt wäre sie nach dem Einkauf falsch. Neue Einträge bekommen die Standard-Priorität „Normal“.
- **Eigene Prioritäten statt fester Stufen**, weil Anlegen/Umbenennen/Löschen gewünscht ist. Aufbau wie bei den
  Kategorien (Muster gibt es schon): Tabelle `shopping_priorities` (Name, Reihenfolge, Farbe aus wenigen
  Design-Token-Akzenten, Symbol), drei Vorlagen mit festen IDs (keine Doppel auf zwei Geräten), „Normal“ ist
  Standard und nicht löschbar. Löschen einer Priorität → ihre Einträge werden „Normal“, mit „Rückgängig“.
  Eintrag bekommt `priority_id` (leer = Normal, damit ältere App-Versionen weiter funktionieren).
- **Auffallen:** farbiger Punkt bzw. Symbol in der Zeile, „Dringend“ zusätzlich deutlich hervorgehoben.
  Keine reine Farbe als einziges Merkmal (Barrierefreiheit): Symbol + Name für Bildschirmleser.
- **Filter im Einkaufsmodus:** Chips „Alle“ + je Priorität, Mehrfachauswahl (z. B. Dringend + Normal). Der Filter
  gilt nur auf diesem Gerät und wird lokal gemerkt. Gruppierung nach Kategorie bleibt; ausgeblendete Einträge
  werden gezählt („3 ausgeblendet“), damit nichts vergessen wird.
- Braucht Migration `0006` (neue Tabelle + Spalte), Rechte-Test-Erweiterung und Sync-Test (Priorität offline
  gelöscht, während ein anderes Gerät sie zuweist → Eintrag fällt auf „Normal“ zurück, nichts verwaist).

### Vorschlag zur Aufteilung von Phase 1
Phase 1 ist groß. Vorschlag: zwei Teilschritte mit je eigenem Halt.
- **1a – Gerüst:** Vite-Projekt, Designsystem, App-Rahmen mit Navigation (Handy + PC), Hell/Dunkel,
  PWA-Grundlage, Login-Seite. Ergebnis: Die App ist zu sehen und bedienbar.
- **1b – Daten:** Datenbank-Migrationen (Schema, Haushalt, RLS, Advisor-Fix), Login gegen Supabase,
  Dexie, Sync-Engine mit Tests. Ergebnis: Anmelden, Haushalt da, Sync getestet.

## 5. Abnahme der ersten Version (nach Phase 3)

- Läuft und ist installierbar auf dem Samsung-Handy und unter Windows 11.
- Login funktioniert, ein Haushalt wird automatisch angelegt, Fremde haben keinen Zugriff (RLS aktiv, Registrierung deaktiviert).
- Einkaufslisten inklusive Artikelvorschlägen und Favoriten sind voll nutzbar.
- Im Flugmodus: App startet, Einkaufsfunktionen funktionieren vollständig.
- Nach dem Wiederverbinden erscheinen Änderungen auf dem anderen Gerät, ohne Duplikate und ohne Datenverlust.
- Design funktioniert auf Handy und großem Monitor.
- Weitere Module lassen sich nach dem Muster in `ARCHITEKTUR.md` ergänzen.
- Dokumentation ist vorhanden und verständlich.

## 6. Die nächsten vier Bausteine (Wunsch des Nutzers, 2026-12-23)

**Seit 2026-12-28 gilt für die Reihenfolge der Fahrplan in Abschnitt 7.** Die Ziele und Regeln hier gelten weiter, soweit dort nichts anderes steht.

**Das ist das Ziel, nicht alles auf einmal.** Vor jedem Baustein gibt es einen eigenen Plan, in dem Einzelheiten bestätigt werden.
Reihenfolge: 5d → 5e (Anhänge in Notizen) → Kalender → Import → Finanzplaner → Rezepte → Push. Wo dieser Abschnitt vom `PROJEKTAUFTRAG.txt` abweicht, gilt dieser Abschnitt.
Mit **Vorschlag** Markiertes ist die Empfehlung von Claude und noch nicht bestätigt, ebenso die Aufteilung in 6a, 6b und 6c.
Was unnötig oder zu aufwendig ist, benennt Claude in jedem Plan.

### 6.1 Damit alles zusammenpasst
Gewünscht sind gutes Zusammenpassen und überall gleiche Regeln. Der technische Weg dorthin ist ein **Vorschlag**, die Regeln gelten
in den vorhandenen Bereichen schon weitgehend:
- **Ein gemeinsamer Anschluss für „Was steht an Tag X an?“:** Jedes Modul liefert seine datierten Einträge (Titel, Tag, Uhrzeit, Person,
  privat ja/nein, Adresse, abhakbar ja/nein). Kalender, Kachel „Heute und morgen“ und der tägliche Push-Überblick benutzen denselben
  Anschluss. Ein neues Modul erscheint dadurch überall, ohne dass der Kalender umgebaut wird. Es werden nie Kopien angelegt.
- Genauso liefert jedes Modul Treffer für die globale Suche und seinen Punkt für „Schnell hinzufügen“.
- **Überall gleiche Regeln:** „Für alle“ / „Nur für mich“, Kategorien mit Farbe aus derselben festen Farbliste, Rückgängig beim Löschen,
  voll offline, Echtzeit über das vorhandene Signal, Gäste lesen nur, Personen sind Mitgliedschaften (nicht Konten).
- **Eine Wiederholungs-Logik** für alles (`shared/recurrence`), auch auf dem Server für Push.
- Privates erscheint nur bei der eigenen Person, auch in Kalender, Suche, Kacheln und Push.

### 6.2 Kalender (Phase 6)
**Ziel:** Ansichten Agenda (Standard am Handy), Woche, Monat · Termine mit Uhrzeit oder ganztägig, Ort, Notiz, Wiederholung, Farbe,
Teilnehmern aus dem Haushalt, „Für alle“ oder „Nur für mich“ · Filter nach Person · fällige Aufgaben und Putzplan-Termine erscheinen und
lassen sich dort abhaken · später auch Essensplan und Fixkosten · Kachel „Heute und morgen“.

**Plan bestätigt (2026-12-23), drei Teile mit je eigenem Handytest:**
- **6a Termine** (umgesetzt 2026-12-24)**:** anlegen und ändern, Agenda, Wiederholung, Teilnehmer, „Für alle“/„Nur für mich“, Kachel „Heute und morgen“. Kalender in der
  unteren Leiste (angepasste Leisten bleiben, wie sie sind).
- **6b Übersicht:** Tag (Zeitleiste), Woche, Monat, Jahr (12 kleine Monate, Tage mit Terminen markiert, Tipp öffnet den Tag) und Agenda, oben
  umschaltbar, zuletzt gewählte Ansicht gemerkt (Wunsch 2026-12-24), Filter nach Person, Aufgaben und Putzplan sichtbar und abhakbar, Feiertage.
- **Entscheidungen 6b (2026-12-24):** zwei Schritte mit je eigenem Handytest: 1) die fünf Ansichten, 2) Aufgaben/Putzplan, Personenfilter,
  Feiertage. A) Ansicht je Gerät merken, Start am Handy Agenda, sonst Monat · B) Jahr markiert nur Termine und Feiertage, keine Aufgaben ·
  C) Personenfilter lässt Termine ohne Person und Aufgaben ohne Zuständige sichtbar · D) Aufgaben im Kalender ausblendbar, je Gerät, anfangs an ·
  E) nur in Teilen eines Bundeslands geltende Feiertage mit Zusatz „nicht überall“.
- **Nach 6b, vor 6c (Wünsche 2026-12-24):** „Bedienung wie im Samsung-Kalender“ mit Wischen, danach **Aufbau im Samsung-Stil**. Ersetzt aus 6b: Umschalter
  oben, gemerkte Ansicht und A). Jetzt gilt: Start immer im Monat, Ansichten im Menü hinter drei Strichen, so wenig wie möglich über dem Kalender, Griff
  statt Zwei-Finger-Zoom im Monat, Woche auf allen Geräten als Leiste mit dem Tag darunter, „Terminplan“ statt „Agenda“, Tipp auf einen Monat im Jahr
  öffnet den Monat. Stand und Reihenfolge in `CLAUDE.md`.
- **6c Ganze App:** globale Suche, „Schnell hinzufügen“, monatliche Export-Erinnerung (6.6).
- Neue Termine stehen auf „Für alle“ (umschaltbar) · Farbe je Termin aus der festen Farbliste, keine Kategorien · die Kachel zeigt nur
  Termine · alle Mitglieder (keine Gäste) dürfen gemeinsame Termine ändern und löschen · Geburtstage sind jährliche, ganztägige Termine ·
  wird der Rhythmus einer Serie geändert, fallen einzeln geänderte Tage weg, mit Warnung vorher.
- **Feiertage:** kein festes Bundesland, sondern in den Einstellungen je Haushalt wählbar (alle 16 Bundesländer oder „Keine Feiertage
  anzeigen“); die Feiertage passen sich automatisch an und werden ohne Internetdienst berechnet.
- Nicht dabei: Zeitzonen, Abgleich mit Google/Apple. Erinnerungen kommen mit Push.
- Abhaken geht nur beim nächsten Termin einer wiederkehrenden Aufgabe; spätere erscheinen blass als Vorschau. Bei „ab Erledigung“ gibt es
  keine Vorschau, weil der nächste Termin erst nach dem Abhaken feststeht.
- Wiederkehrende Termine erst einfach: „nur diesen“ ändern oder absagen oder „alle“. „Dieser und alle folgenden“ erst, wenn es fehlt.
- Die Benachrichtigungsübersicht aus dem Auftrag entfällt: Agenda, Kacheln und später Push zeigen dasselbe.

### 6.3 Finanz- und Budgetplaner (Phase 9; ersetzt die alten Phasen 9 und 10)
**Grundsatz:** Übersicht und feste Kosten, kein Haushaltsbuch. Niemand muss einzelne Einkäufe eintragen. Keine Datei-Uploads, keine IBAN
oder Kontonummern, **keine** Verbindung zum Einkauf.

**Ziel:** Einnahmen und Fixkosten/Abos mit Betrag, Rhythmus (monatlich, vierteljährlich, jährlich), Kategorie, Abbuchungstag ·
„frei verfügbar pro Monat“ = Einnahmen minus Fixkosten, jährliche Kosten auf den Monat umgerechnet · auf Wunsch einfache Budgets für Bereiche
(z. B. Lebensmittel) ohne Einzelausgaben · größere Ausgaben bei Bedarf von Hand · Diagramme: feste Kosten nach Kategorie, Verlauf übers
Jahr · Hinweise auf auslaufende Verträge und Kündigungsfristen (einfaches Feld „kündbar bis“) · Abbuchungen im Kalender · Standard „Nur für mich“, auf Wunsch für den Haushalt ·
Kachel „Frei verfügbar diesen Monat“ und nächste Abbuchungen.

**Vorschläge:**
- Zusätzlich „halbjährlich“ (häufig bei Versicherungen).
- ~~Eine von Hand eingetragene Ausgabe zählt nicht doppelt zum Budget~~ → ersetzt durch F) unten.
- „Nur für mich“ schützt vor den anderen Mitgliedern. Wer das Supabase-Projekt verwaltet, kann technisch alles lesen.

**Bestätigt (2026-12-23):** Beträge bekommen „gilt ab“. Sonst würde eine Preiserhöhung rückwirkend auch die alten Monate im
Jahresverlauf ändern. Vorher gibt es einen Import, der nie etwas überschreibt (6.6).

**Plan bestätigt (2026-12-24), zwei Teile mit je eigenem Handytest** (Vorschau: `docs/vorschau-finanzen.html`):
- **Teil 1 (umgesetzt 2026-12-24):** Einnahmen, Fixkosten, „gilt ab“, „frei verfügbar“, „kündbar bis“/„läuft bis“ (Hinweis 30 Tage vorher), Kachel, Beträge verbergen, Export und Import.
- **Teil 2 (umgesetzt 2026-12-25, Vorschau `docs/vorschau-finanzen-2.html`):** Budgets, einmalige Ausgaben und Einnahmen, zwei Diagramme (ohne Paket), Abbuchungen und Kündigungsfristen im Kalender.
- **A) Zwei getrennte Töpfe** „Nur für mich“ und „Für alle“, nie vermischt. Der eigene Mietanteil steht bei einem selbst als Fixkosten. Neues ist immer „Nur für mich“.
- **B) Kategorien:** Vorschlagsliste und freier Text, keine Verwaltung, keine eigenen Farben.
- **C) Gäste sehen den Finanzbereich gar nicht** (Wunsch 2026-12-24), auch nicht „Für alle“, auch auf dem Server geschützt. Gemeinsames sehen nur Eigentümer
  und Mitglieder. Wird jemand zum Gast, löscht die App die Finanzdaten dieses Haushalts auf dem Gerät; Bereich und Kachel verschwinden.
- **D) Kalender:** Abbuchungen anfangs sichtbar, je Gerät ausblendbar, Privates nur bei der eigenen Person.
- **E) IBAN:** Textfelder und Import nehmen keine an.
- **F) Budgets (bestätigt 2026-12-25):** fester Betrag im Monat, immer voll abgezogen, kein Verfolgen. Budget und einmalige Ausgabe werden nicht verrechnet;
  gibt es für die Kategorie ein Budget, sagt das Formular nur: „Für Geschenke gibt es ein Budget. Beides wird abgezogen.“
- **G) Jahresdiagramm (bestätigt 2026-12-25):** die nächsten 12 Monate ab dem aktuellen statt Januar bis Dezember, mit Pfeilen zum Blättern.
- **H) Kalender (bestätigt 2026-12-25):** keine Einnahmen; ab drei Abbuchungen am Tag eine Sammelzeile, getrennt für „Nur für mich“ und „Für alle“.
  Einträge ohne Abbuchungstag stehen nicht im Kalender.
- „Gilt ab“ umfasst Betrag, Rhythmus und Abbuchungstag. Neue Einträge zählen ab dem aktuellen Monat, ein früherer ist wählbar.
- „Beträge verbergen“ gilt je Gerät überall, auch in Kachel und Kalender. Kategorien werden ohne Groß-/Kleinschreibung verglichen.
- Nicht dabei: Kontostand, Kosten zwischen Personen aufteilen, Wöchentliches, Verschieben am Wochenende.

### 6.3a Sicherheit: Anmeldung und Passwort (Plan bestätigt 2026-12-25; Teil 1 hochgeladen, `0022` angewendet, Teil 3 auf Wunsch später)
Reihenfolge: Teil 1 → Handytest → Teil 2 → Handytest → Teil 3. Danach Finanzen Teil 2. Keine neuen Pakete, `LOCAL_DB_VERSION` bleibt.

**Teil 1 (ohne DB-Änderung): Passwort ändern, andere Geräte abmelden, Content-Security-Policy**
- Einstellungen → Konto → „Passwort ändern“: altes Passwort, neues zweimal (mind. 10 Zeichen). Andere Geräte werden danach abgemeldet.
  Das alte Passwort nie im normalen Client per Anmeldung prüfen (würde eine Sitzung mit Code durch eine ohne ersetzen).
- „Auf allen anderen Geräten abmelden“ (`signOut({ scope: 'others' })`): Ein schon ausgestellter Zugang gilt bis zu 1 Stunde weiter. Die Daten **auf** dem anderen
  Gerät bleiben dort (feste Regel zu lokalen Daten), es gleicht aber nicht mehr ab.
- Content-Security-Policy als `<meta>` nur in der gebauten App: Skripte nur von der App selbst (das kleine Hell/Dunkel-Skript per Prüfsumme), Verbindungen nur
  zur App und zum eigenen Supabase-Projekt, Bilder nur App/`blob:`/`data:`. Stile brauchen `'unsafe-inline'` (Editor, Meldungen). Grenze: Schutz gegen Einbetten in
  fremde Seiten (`frame-ancestors`) geht bei GitHub Pages nicht.

**Teil 2: Zwei-Faktor-Anmeldung** (`0022_zwei_faktor`, angewendet 2026-12-25; Rechte-Test 324–349, Notfall-SQL `supabase/notfall/0022_zuruecksetzen.sql`)
- Freiwillig je Konto, Authenticator-App. Einrichten: QR-Code (kommt von Supabase) oder Schlüssel kopieren, Code eingeben. Einrichten beendet alle anderen Sitzungen des Kontos.
- Anmelden: Passwort, dann Code. Beides läuft in einem vorläufigen Zugang; erst mit Code wird das Gerät angemeldet. Offline bleibt die App ohne Code benutzbar.
- Server: ohne Code kein Zugriff auf Tabellen, Fotos, Signale, Funktionen. Tabellen und Funktionen melden HTTP 401 `second_factor_required`, wartende Änderungen bleiben auf
  dem Gerät. Die App prüft die Stufe der Sitzung vor jedem Abgleich (Daten und Fotos) und führt zur Code-Eingabe.
- Reihenfolge: `0022` → neue Fassung von `homebase-delete-account` (verlangt auch den Code, eigene Freigabe) → erst dann die App, in der man den Faktor einrichten kann.
- Handy verloren: 1. Ersatzcodes, 2. zweites Gerät, 3. der Projektinhaber entfernt den Faktor in Supabase, nachdem er die Person persönlich erkannt hat.
  Ersatzcodes sind bei Supabase noch experimentell, deshalb vorerst weggelassen: Es bleiben Weg 2 und 3. Die App rät beim Einrichten zu einer zweiten Authenticator-App.
- Umgesetzt am 2026-12-25 (Verhalten in ARCHITEKTUR.md §7) und hochgeladen.

**Teil 3: „Passwort vergessen“**
- Code per E-Mail in der App eintippen (kein Link: Der öffnet auf dem iPad Safari statt der installierten App), bei Zwei-Faktor zusätzlich deren Code, dann neues Passwort.
  Dieselbe Antwort, egal ob es das Konto gibt.
- Supabase schickt ohne eigenes Postfach nur E-Mails an Mitglieder des Supabase-Teams. Nötig ist ein Versand-Postfach (Vorschlag: eigene kostenlose
  Adresse nur dafür). Das Passwort dafür trägt nur der Nutzer in Supabase ein.

### 6.3b Finanzen vereinfachen (Block A im Fahrplan; zweite Fassung, bestätigt und umgesetzt am 2026-12-28; Vorschau `docs/vorschau-finanzen-3.html`)
Gilt vor 6.3 und vor 7.1 A, wo es abweicht. Keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt 13. **Vorhandene Einträge werden nicht umgeschrieben**, nur anders gerechnet und angezeigt.

**Änderungen des Nutzers (2026-12-28):** (1) nicht alles auf einer Seite, sondern oben eine kurze Übersicht und darunter Reiter. (2) Seltene Zahlungen werden nicht auf den Monat umgerechnet abgezogen,
sondern zählen nur in ihrem Abbuchungsmonat; dazu Monatswechsler, Infozeile und Rücklage als reine Info.
**Änderungen bei der Bestätigung (2026-12-28):** (3) **Einmaliges zählt im jeweiligen Monat mit**, der Reiter bleibt. (4) „Rücklage für Seltenes“ heißt „Monatlich zurücklegen: … €“, darunter klein wofür; Antippen erklärt es.
**Bestätigt:** Jahresdiagramm weg, Liste „Kündigungsfristen“.

**Rechnung: ein echter Monat**
- Gerechnet wird immer für den Monat im Wechsler. Er beginnt beim laufenden Monat und geht zwei Jahre voraus. Vergangene Monate gibt es nicht.
- **Monatliches** zählt in jedem Monat, auch ohne Datum und auch, wenn „gilt ab“ erst später liegt. Es gilt der Betrag des gezeigten Monats, vor dem ersten der erste (`stepAt ?? steps[0]`). Geplante
  Änderungen („ab März 12,99 €“) sieht man also im Wechsler.
- **Vierteljährliches, Halbjährliches, Jährliches** (Ausgaben und Einnahmen) zählt voll in den Monaten seiner Abbuchung und sonst gar nicht. Der Takt geht vom gespeicherten Datum aus und zählt ab diesem Monat,
  frühestens ab dem gespeicherten Beginn, genau wie im Kalender (Test: Monatsergebnis gleich `debitsIn`). Liegt die Abbuchung nach „Läuft bis“, zählt sie nicht.
- **Seltenes ohne Monat** (vorhandene Einträge): Die App rät nicht und zählt es in keinem Monat mit. Es steht im Reiter oben mit „Monat fehlt, bitte eintragen“, in der Übersicht steht ein Hinweis.
- „Läuft bis“ bei Monatlichem: Der letzte Monat zählt noch ganz.
- **Frei verfügbar im Monat = Einnahmen − Fixkosten ± Einmaliges (− Budgets, wenn eingeschaltet).**
- **Monatlich zurücklegen** = alle seltenen Ausgaben, bei denen ab dem gezeigten Monat noch eine Abbuchung kommt, auf den Monat umgerechnet (je Eintrag gerundet: Vierteljahr durch 3, Halbjahr durch 6, Jahr durch 12), auch solche ohne
  Monat. Reine Info, wird nie abgezogen. Seltene Einnahmen werden nicht dagegen gerechnet. Ohne seltene Ausgaben fehlt die Zeile.
- Budgets zählen jeden Monat; eines mit anderem Rhythmus (nur über Import möglich) wird auf den Monat umgerechnet.
- Eigene Rechenfunktion. `activeStep`, `nextDue` und `debitsIn` bleiben, denn daran hängt der Kalender (Test: Kalender vorher und nachher gleich). Die Töpfe bleiben getrennt.

**Seite**
- Oben immer: Topf, Wechsler „‹ Januar 2027 ›“ (Antippen des Namens springt zum laufenden Monat), große Zahl „Frei verfügbar“, darunter Einnahmen, Fixkosten und Budgets mit dem Schalter „einrechnen“ in
  derselben Zeile. Der Balken entfällt, damit die Übersicht kurz bleibt.
- **Infozeilen**, nur wenn es etwas gibt: „Diesen Monat zusätzlich: Autoversicherung 540,00 €“, bei Einnahmen „Diesen Monat kommt dazu: Weihnachtsgeld 1.200,00 €“, „Monatlich zurücklegen: 63,36 €“,
  Fristen und Enden der nächsten 30 Tage in Orange. Mehr als zwei Namen werden zu „und 2 weitere“.
- **Reiter:** Einnahmen, Fixkosten, Budgets, Einmalig, Kündigungsfristen. Am Handy eine Zeile zum Wischen; der gewählte rückt ins Bild. Alle Reiter gibt es immer, auch leer. Die Adressen `?ansicht=` bleiben, dazu `fristen`.
- **Einnahmen und Fixkosten:** was im gezeigten Monat zählt mit echtem Betrag, Teures zuerst, darunter „Zusammen“. Darunter getrennt „Kommt in anderen Monaten“ mit Betrag und nächstem Monat (sonst „keine Abbuchung mehr“), nicht mitgezählt.
  Kategorie, nächste Abbuchung, geplante Änderung und Frist bleiben klein am Eintrag. Beendetes zugeklappt am Ende. Unter den Fixkosten das Diagramm nach Kategorie für den gezeigten Monat.
- **Budgets:** Liste und „Zusammen“. **Einmalig:** der gezeigte Monat mit „Zusammen“, darunter geplante andere Monate, frühere auf Wunsch.
- **Kündigungsfristen:** unabhängig vom Monat, nächste zuerst, vergangene darunter mit „Frist vorbei, Datum prüfen“. „Zusammen“ ist hier, was die Verträge mit noch offener Frist im Schnitt je Monat kosten.
- Die Liste „Nächste Abbuchungen“ entfällt auf der Seite, weil der Wechsler das zeigt. In Kalender und breiter Kachel bleibt sie.
- Summen ändern sich beim Hinzufügen, Ändern und Entfernen sofort. Nach dem Speichern bleibt man im Monat; der Reiter wechselt nur, wenn der Eintrag in einen anderen gehört.
- **PC:** links die Übersicht, rechts Reiter und Liste. iPad wie Handy.
- **Schalter:** anfangs an, gilt für beide Töpfe und alle eigenen Haushalte, auch in Kachel und Widget (dort „ohne Budgets“, wenn aus). Für das Konto auf allen Geräten in `profiles.settings.layout`
  (Typ, Leseprüfung und `FIELDS`). Ändert nur die eigene Ansicht. Ohne Budgets ist er nicht zu sehen.
- **Kachel und Widget:** laufender Monat, gleiche Rechnung, „Frei verfügbar im Dezember“. Klein weiter ohne Abbuchungen. Groß: Kategorien statt Jahresdiagramm.
- **Beträge verbergen** gilt überall, auch in Infozeilen, Rücklage, Fristen und Diagramm.

**Formular**
- **Monatlich:** Bezeichnung, Betrag, „Wie oft?“, Kategorie, „Wer sieht das?“. Kein Datum nötig. Unter „Mehr“ freiwillig „Tag der Abbuchung“ (nur für den Kalender), Kündbar bis, Läuft bis, Notiz.
- **Seltener:** Darunter erscheint „Abgebucht im“ (Einnahmen: „Kommt im“), Pflicht, und „Tag“. Jährlich ein Monat, halbjährlich ein Paar („Januar und Juli“), vierteljährlich eine Reihe („Jan., Apr., Juli, Okt.“).
  Der Tag steht auf dem 1. und ist änderbar; er ist nur für den Kalender. Gespeichert wird wie bisher ein Datum: der nächste passende Monat, der laufende zählt dabei mit.
- **Vorhandenes:** Monat und Tag werden aus dem gespeicherten Datum angezeigt. Unberührt bleibt es Zeichen für Zeichen. Fehlt der Monat schon und bleibt der Rhythmus gleich, ist er beim
  Bearbeiten nur ein Hinweis. Bei jedem Wechsel auf einen seltenen Rhythmus ist er Pflicht. Angezeigt wird immer das Datum der bearbeiteten Stufe.
- **Nur der Tag geändert:** Jahr und Monat des gespeicherten Datums bleiben. Beginnt es erst später als im nächsten passenden Monat, steht dort „zum ersten Mal im Juli 2027“. Neu berechnet wird nur bei
  anderem Monat oder Rhythmus.
- **Tag 29 bis 31** geht nie verloren: Gibt es ihn im nächsten Monat nicht, wird ein Termin desselben Takts in einem längeren Monat gespeichert (`anchorIn`). Jährlich im Februar gibt es Tage bis 29.
- **„Gilt ab“ entfällt** beim Eintragen, die App setzt den laufenden Monat. Wählt man selbst einen Monat vor dem gespeicherten Beginn, rückt dieser beim Speichern dorthin, sonst zeigte der Kalender den falschen Termin.
  Es zählt der gewählte Monat, nicht ein Ersatztermin für Tag 31, und nur, wenn die Änderung sofort gilt. Bei „Gilt ab“ einem späteren Monat bleibt alles davor unberührt.
- **Betrag oder Rhythmus geändert:** eine Zeile „Gilt ab“ mit „Sofort“ (vorbelegt) oder einem späteren Monat. „Sofort“ behält frühere Beträge im Verlauf; ist der Eintrag erst diesen Monat oder später gestartet, wird
  der Betrag ersetzt. Schon geplante Änderungen bleiben. Sie stehen direkt unter dem Betrag („ab März 2027 sind 12,99 € geplant“) mit
  „Entfernen“, damit klar ist, warum sich ein späterer Monat nicht ändert. Bei Beendetem fehlt die Zeile, der Betrag wird berichtigt.
- **Einmaliges:** Datum bleibt oben und Pflicht. Der Hinweis „Beides wird abgezogen“ bei Einmaligem und Budget derselben Kategorie bleibt, solange Budgets eingerechnet sind. „Läuft bis“ vor dem laufenden Monat: „Schon vorbei, zählt dann nicht mit“, Speichern geht trotzdem.
- **Überlappung:** Die beiden Felder gibt es nicht mehr, übrige Datumsfelder stehen in eigener Zeile. Dazu eine Regel für alle Datumsfelder der App; die Ursache (vermutlich die Mindestbreite auf iPhone und
  iPad) bestätigt erst das echte Gerät.

**Grenzen:** Fehlt der Monat nur bei einer geplanten Änderung (aus einer alten App-Fassung), hilft nur „Entfernen“ und neu eintragen. Beginnt Seltenes bewusst später und in einem kurzen Monat, wird aus Tag 31 dessen letzter Tag. Monatliches, das erst später beginnt, zählt sofort mit. Bei einer neuen Miete deshalb einen Eintrag führen und den neuen Betrag „ab März“ eintragen, sonst zählen bis zum Ende der alten beide. Neues Seltenes beginnt immer im nächsten passenden Monat, ein erst
späterer erster Termin lässt sich nicht eingeben. Der Kalender zeigt
Abbuchungen weiter erst ab dem gespeicherten Beginn. Geräte mit der alten App-Fassung zeigen bis zum Update die alten Summen, Daten gehen nicht verloren.

**Test:** Rechenregeln mit Tests (jeder Rhythmus über Jahreswechsel, Einnahmen, Datum vor und nach dem gezeigten Monat, 31. in kurzen Monaten, nur Tag geändert, Rhythmuswechsel, gilt ab in der Zukunft, geplante Änderung, Ende, fehlender Monat,
Rücklage, Schalter), Öffnen und Speichern ohne Änderung schreibt nichts, Kalender unverändert, Browser-Test, Prüfagent voll.

### 6.3c Sicherheits-Check (Block B im Fahrplan; Plan bestätigt 2026-12-28)
Umfang: die Liste in 7.1 B. Erst prüfen, dann Bericht „sicher / verbessern / Risiko“, dann ein eigener Plan für die Verbesserungen. In der Prüfung wird an App, Datenbank und Einstellungen nichts geändert.

**Vier Wege, je nach Gefahr für echte Daten:**
1. **Nur lesen:** Code, Migrationen, Serverfunktionen, die ganze Git-Geschichte, GitHub-Abläufe, die gebaute App. In Supabase nur Regeln, Rechte, Einstellungen und Advisors, keine Inhalte aus Haushalten.
2. **Testserver auf dem PC mit erfundenen Konten:** Schadcode in allen Textfeldern, gefährliche Links, eingefügter Text, Import-Dateien, falsche Dateien als Foto, versteckte Adressen, Gast und Fremde. Echte Fassung mit CSP.
3. **Probelauf in der echten Datenbank, der sich vollständig zurücknimmt:** erfundene Personen versuchen Fremdes zu lesen, sich zu befördern, Haushalte zu wechseln und Codes zu raten. Das SQL wird vorher gezeigt.
4. **Echter Server von außen, ohne Anmeldung:** wenige einzelne Anfragen, die abgelehnt werden müssen. Kein Massen-Raten auf dem echten Server.

**Regeln:** Funde, die sich ausnutzen lassen, stehen bis zur Behebung nur im Chat, nie im öffentlichen Repo. Findet sich etwas Dringendes, wird sofort Bescheid gegeben. Geheime Werte werden nie angezeigt, nur ihr Fundort.
**Nutzer:** Einstellungen, die nur im Dashboard von Supabase und GitHub zu sehen sind, und der offene Zwei-Faktor-Test (Test 2) mit Testkonto.

**Verbesserungen (bestätigt 2026-12-28):** Offene Einladungen einer Person werden zurückgezogen, wenn sie entfernt wird, austritt oder nicht mehr Eigentümer ist. Änderungszeiten
höchstens einen Tag voraus, unbekannte Symbole und extrem verschachtelte Notizen stören keine Ansicht, Größengrenze für die Einstellungen im Profil, Rezeptlinks werden auch beim
Anzeigen geprüft, Veröffentlichung mit festgelegten Bausteinen und kleinsten Rechten. Datenbank: `0024_absichern`.

**Bewusst akzeptierte Risiken (Entscheidung des Nutzers, 2026-12-28):**
- **Gestohlenes, entsperrtes Gerät:** Die Daten liegen auf dem Gerät, damit die App offline geht. Davor schützen nur Gerätesperre und Löschen aus der Ferne.
- **Mitglieder, denen man nicht trauen kann:** Wer eingeladen ist, kann den gemeinsamen Haushalt stören, aber nichts Privates oder Fremdes lesen. Deshalb nur Vertraute einladen.
- **Beitritt neuer Konten:** Die Begrenzung der Fehlversuche kann vorübergehend auch Eingeladene aufhalten. Daten sind nicht betroffen.
- **Gemeinsame Adresse `kumo5.github.io`:** Alle Seiten dort teilen sich einen Bereich im Browser. Dort nur eigene Projekte veröffentlichen.
- **Einbetten in fremde Seiten:** Lässt sich bei GitHub Pages nicht ganz verhindern.
- **Datensicherung:** Es gibt nur den eigenen Export (Fotos seit 6.3d). Deshalb erinnert die App monatlich daran.

### 6.3d „Passwort vergessen“ und Sicherung mit Fotos (Block J, erster Teil; **bestätigt am 2026-12-29 mit allen drei Empfehlungen, umgesetzt und hochgeladen am 2026-12-29**; Vorschau `docs/vorschau-sicherung.html`)
Keine DB-Änderung, keine Pakete, keine Serverfunktion, `LOCAL_DB_VERSION` bleibt 13. Zwei Teile, ein Block, ein Hochladen. Ersetzt den Kurzplan „Teil 3“ in 6.3a.

**Teil 1: Passwort vergessen**
- Anmeldeseite → „Passwort vergessen?“ → E-Mail-Adresse → Code aus der E-Mail → (nur mit Zwei-Faktor: Code der Authenticator-App) → neues Passwort zweimal → angemeldet.
- Alles läuft in einem vorläufigen Zugang (`createTemporaryClient`), wie beim Anmelden. Erst wenn das neue Passwort gilt, bekommt das Gerät die Anmeldung. Abbrechen ändert nichts.
  Lokale Daten werden dabei nie gelöscht. Danach werden die anderen Geräte abgemeldet; klappt das nicht, sagt die App es.
- Supabase: `resetPasswordForEmail`, `verifyOtp` (Art „recovery“), `updateUser`. Mit Zwei-Faktor verlangt auch der Server den zweiten Code, bevor er das Passwort ändert.
- Die App zeigt immer denselben Text, egal ob es das Konto gibt; nur „keine Verbindung“ meldet sie. Neuer Code frühestens nach 60 Sekunden.
  Folge: Ein gestörtes Postfach sieht man nicht. Deshalb steht auf der Code-Seite, an wen man sich wendet, wenn nichts ankommt.
- Adresse und Zeitpunkt merkt sich das Gerät 15 Minuten, damit die Code-Seite noch da ist, wenn iOS die App beim Wechsel ins Postfach neu lädt. Der Code und das Passwort werden nie gespeichert.
  Lädt die App erst nach dem eingetippten Code neu, ist der Code verbraucht: Die App merkt sich das und bittet um einen neuen. Nach Erfolg und beim Abmelden wird alles Gemerkte gelöscht.
- Auch erreichbar, wenn man angemeldet ist (Einstellungen → Passwort ändern → „Passwort vergessen?“), nur für das eigene Konto. Sonst müsste man sich dafür abmelden und verlöre die lokalen Daten.
- Der Versand läuft über ein eigenes Postfach (EINRICHTUNG.md). Es gilt für das ganze Projekt „meine-apps“. Adresse und Passwort des Postfachs stehen nur in Supabase, nie im Repo oder Chat.
- Einstellungen in Supabase: Code 8-stellig, 15 Minuten gültig, höchstens 30 E-Mails pro Stunde, Vorlage „Reset password“ nur mit Code und ohne Link, Hinweis-Mail „Passwort geändert“ an.
- **Vorher prüft jedes Mitglied seine Adresse** (Einstellungen → Konto): Eingeladene haben sie nur zweimal eingetippt, nie bestätigt. Künftig öffnet das Postfach zu dieser Adresse das Konto, außer mit Zwei-Faktor.
- Auch die Vorlage „Magic link“ bekommt einen kurzen deutschen Text ohne Link: Diese E-Mail kann danach ebenfalls ausgelöst werden, die App nutzt sie nicht.
- Bewusst in Kauf genommen: Mit einer bekannten Adresse lassen sich ungewollte E-Mails auslösen und das Kontingent von 30 pro Stunde aufbrauchen. Ein Konto öffnet das nicht.
- Erst einrichten und mit einem Testkonto prüfen, dann hochladen: Ohne Postfach käme bei Mitgliedern keine E-Mail an.

**Teil 2: Sicherung mit Fotos**
- „Daten exportieren“ bekommt „Fotos mitnehmen“ (angehakt, mit Anzahl und Größe) und speichert dann eine ZIP-Datei: die bisherige JSON-Datei und dazu der Ordner `fotos`. Ohne Haken bleibt es die JSON-Datei.
- Fotos: Artikel, Kategorien, Lagerorte, Rezepte, Notizen. Fotos privater Notizen nur mit „Auch meine privaten Einträge mitnehmen“. Weiter je Haushalt eine Datei, die monatliche Erinnerung bleibt.
- Fotos, die nicht auf dem Gerät sind, lädt die App vorher nach. Fehlt danach noch eines, fragt sie: noch einmal, ohne diese sichern oder abbrechen. Nie eine unvollständige Sicherung ohne Hinweis.
- Importieren nimmt beides an, alte JSON-Dateien bleiben lesbar. Neue Einträge kommen mit ihrem Foto. Jedes Foto bekommt einen neuen Dateinamen und wird wie ein neu aufgenommenes später hochgeladen.
  „Import zurücknehmen“ leert an den entfernten Einträgen auch den Verweis auf das Foto, sonst bliebe die Datei für immer liegen.
- Vorhandene Einträge und Fotos bleiben unverändert. Einzige Ausnahme, nur nach eigenem Ankreuzen, ist der nächste Punkt.
- „Fehlende Fotos ergänzen“ (Frage 2): eigener Punkt in der Vorschau, nie angehakt, mit Namen der Einträge. Gilt für Artikel, Kategorien, Lagerorte und Rezepte, nicht für Notizen.
  (a) Vorhandener Eintrag ohne Foto: bekommt das aus der Datei. (b) Eintrag mit Foto, dessen Datei verloren ging: Dieselbe Datei kommt zurück, der Eintrag selbst ändert sich nicht (geht auch bei Notizen).
  Im gemeinsamen Haushalt sehen es alle; die Nachfrage vor dem Speichern nennt auch diese Fotos. Beim Zurücknehmen bleibt ein ergänztes Foto stehen, wenn der Eintrag inzwischen geändert wurde.
- Die ZIP-Datei schreibt und liest eigener, kleiner Code (Fotos sind schon verkleinert, sie werden nur aneinandergehängt). Von Windows neu gepackte Dateien gehen auch (`DecompressionStream`).
- Fremde Dateien werden geprüft: nur echte WebP/JPEG/PNG bis 2 MB, höchstens 1600 Pixel, nur Fotos, auf die ein Eintrag zeigt.
- Grenze je Datei: 200 MB und 20.000 Einträge, für Export und Import gleich. Wird es mehr, sagt die App es vor dem Speichern und bietet die Sicherung ohne Fotos an. (Stand 2026-12-29: alle Fotos zusammen unter 1 MB.)
- Nicht dabei: Mitglieder, Konten, Einstellungen. Verläufe stehen wie bisher in der Datei, werden aber nicht eingelesen.

**Bewusst weggelassen:** CAPTCHA, Aufteilen auf mehrere Dateien, Passwort auf der ZIP-Datei, automatische Sicherung in eine Cloud, alle Haushalte in einer Datei, E-Mail-Adresse ändern, .ics-Import, Aufräumen verwaister Fotos.

**Tests:** Logik (Code falsch, abgelaufen, Funkloch vor und nach dem Speichern, mit und ohne Zwei-Faktor; ZIP hin und zurück, kaputte und riesige Dateien, alte JSON-Datei, private Fotos, Gast,
Zurücknehmen), Browser (375, 820, 1280 px, offline) mit erfundenen Konten auf dem Testserver, Prüfagent voll. Echter Versand nur mit einem Testkonto des Nutzers.

**Entschieden (2026-12-29):** eigene Gmail-Adresse nur für Homebase (richtet der Nutzer ein, EINRICHTUNG.md 2.6) · „Fehlende Fotos ergänzen“ freiwillig · Hinweis-Mail „Passwort geändert“ an.
**Reihenfolge vor dem Hochladen:** Postfach einrichten → Test mit Testkonto auf dem PC → alle Mitglieder prüfen ihre Adresse → Freigabe.

### 6.4 Rezepte und Essensplan (Phase 8)
**Ziel:** Rezepte mit Zutaten, Mengen, Schritten, Portionen, Foto, Tags; Portionen umrechnen · Rezept aus kopiertem Text einfügen, Zutaten
so gut wie möglich erkennen · Kochmodus (große Schrift, Bildschirm bleibt an, Schritte abhaken) · Wochenplan mit Mahlzeiten · Zutaten auf
die Einkaufsliste, abzüglich Vorrat, mit den bestehenden Artikeln · „Was kann ich kochen?“, bald Ablaufendes bevorzugt · „Gekocht“ zieht
auf Wunsch Zutaten aus dem Vorrat ab · Essensplan im Kalender · Kachel „Heute gibt es …“.

**Vorschläge:**
- Beim Einfügen zeigt die App immer erst, was sie erkannt hat, zum Korrigieren. Sie arbeitet auf dem Gerät, ohne KI-Dienst.
- g/kg und ml/l lassen sich umrechnen, „2 EL“ oder „1 Packung“ nicht. Dort fragt die App nach, statt still falsch zu rechnen.
- „Was kann ich kochen?“ sortiert nach fehlenden Zutaten („alles da“, „2 fehlen“).

**Plan (bestätigt am 2026-12-25, auch: Rezepte gemeinsam im Haushalt, Vorgemerktes ohne Tag höchstens 14 Tage, Abgelaufenes zählt nicht; Vorschau `docs/vorschau-rezepte.html`, Datenbank `supabase/migrations/0023_rezepte.sql`)**
- **Teil 1:** Rezepte (Zutaten, Portionen, Schritte, Foto, Tags, Link), Rezept aus kopiertem Text einfügen, Zutaten mit einem Tipp auf die Einkaufsliste,
  Vorgemerktes. Dazu Suche, Plus, Export und Import. **Teil 2:** Wochenplan, Einkauf für die Woche, Kachel „Heute gibt es …“, Essensplan im Kalender.
  **Teil 3:** Kochmodus, „Gekocht“ zieht auf Wunsch vom Vorrat ab, „Was kann ich kochen?“. Jeder Teil mit eigenem Handytest, eine Migration für alle drei.
- **Zutat = bekannter Artikel.** Beim Eintippen dieselben Vorschläge wie im Einkauf. Gleich geschrieben passt von selbst; bei Ähnlichem („Zwiebel“, „Zwiebeln“)
  fragt die App, sie führt nie still zusammen. Neue Artikel entstehen erst beim Speichern des Rezepts. Umbenennen zieht die Zutaten mit (Reparatur wie im Vorrat).
- **Abgleich** für die gewählten Portionen, schon auf der Rezeptseite zu sehen. Derselbe Artikel an zwei Stellen im Rezept wird vorher zusammengezählt.
  1. „Haben wir immer da“ (Salz, Öl): nie auf die Liste. 2. Vorrat reicht: nicht auf die Liste. 3. Vorrat reicht nur teilweise: nur die fehlende Menge.
  4. Steht schon auf einer Liste: zählt wie Vorrat, über alle Listen zusammen, auch abgehakt, solange der Einkauf nicht abgeschlossen ist (Abgehaktes wird nie erhöht).
  Steht er dort nur ohne Menge oder in anderer Einheit („1 Netz“), braucht das Rezept aber z. B. 500 g: „Bitte prüfen“ mit dem Hinweis, was gebraucht wird.
  5. Vorrat nicht vergleichbar („2 Zwiebeln“, im Vorrat „1 Netz“, ohne Menge, oder nur zum Teil vergleichbar und der Rest reicht nicht): „Bitte prüfen“, nicht
  ausgewählt, mit einem Tipp dazu. Der Tipp trägt nur ein, was nach Abzug des vergleichbaren Teils von Vorrat und Liste fehlt. 6. Fehlt: auf die Liste.
- **Rechnung:** fehlt = Bedarf + Bedarf aller anderen vorgemerkten Gerichte − Vorrat − offene Listeneinträge, mindestens 0 und höchstens der eigene Bedarf.
  So teilen sich zwei Rezepte nicht dieselben 500 g. Das eigene Gericht zählt nie bei den anderen mit. Abgelaufenes zählt nicht (Hinweis). Steht
  der Artikel schon offen auf der Liste, wird die fehlende Menge dazugezählt (kein zweiter Eintrag):
  zuerst auf der gewählten Liste, sonst dort, wo er schon steht. Ein Eintrag ohne Menge bekommt die fehlende Menge; einer in anderer Einheit bleibt, der Bedarf
  kommt als Notiz dazu. Wie Einheiten zählen, steht unten bei „Mengenregel“.
- **Mengenregel** (Wunsch 2026-12-25: richtig umrechnen, „1 EL“ oder „1 Prise“ nie falsch verrechnen). Jede Zeile der Tabelle wird ein automatischer Test.
  - Gerechnet wird nur innerhalb derselben Art: Gewicht (g, kg), Volumen (ml, l), Stück (auch ohne Einheit), sonst nur gleiche Einheit mit gleicher Einheit.
    Nie zwischen Gewicht und Volumen (200 g Milch sind nicht 200 ml), nie zwischen Packung und Gramm.
  - **Küchenmaße** (EL, TL, Prise, Messerspitze, Zehe, Tasse, Schuss, Handvoll) und Zutaten ohne Menge werden nie gerechnet: weder als Bedarf anderer Gerichte
    noch gegen Vorrat oder Liste, und nie vom Vorrat abgezogen. Sie zählen auch nie als „1 Stück“. Auf die Liste kommt nur der Artikel ohne Menge.
  - Ein Posten im Vorrat ohne Menge zählt hier nicht als 1 Stück (anders als beim Mindestbestand), sondern führt zu „Bitte prüfen“.
  - Braucht ein anderes vorgemerktes Gericht denselben Artikel in einer nicht vergleichbaren Einheit und würde der Vorrat sonst reichen: ebenfalls „Bitte prüfen“.
  - Steht ein Artikel im Rezept mit Menge und mit Küchenmaß („200 ml Öl“ und „2 EL Öl“), wird nur die Menge gerechnet, das Küchenmaß steht als Hinweis dabei.
    Zwei nicht vergleichbare Mengen („2 Zwiebeln“ und „100 g Zwiebeln“) werden nicht zusammengezählt: „Bitte prüfen“, beide Mengen stehen da.
  - Gerundet wird erst ganz am Ende die fehlende Menge, immer auf: auf ganze Stück, Packungen usw., bei Gewicht und Volumen auf ganze g und ml
    (mit kleiner Toleranz, damit 0,1 + 0,2 nicht 1 zu viel ergibt; Summen auf 3 Nachkommastellen). Angezeigt in kg/l ab 1000.

  | Rezept braucht | Vorrat | Offen auf der Liste | Ergebnis |
  |---|---|---|---|
  | 500 g Mehl | 1 kg | – | reicht |
  | 1,5 kg Kartoffeln | 750 g | – | 750 g fehlen |
  | 750 ml Milch | 0,5 l | – | 250 ml fehlen |
  | 500 g Mehl | 200 g | 0,1 kg | 200 g fehlen, auf der Liste stehen danach 0,3 kg |
  | 200 g Milch | 1 l | – | Bitte prüfen |
  | 500 g Spaghetti | 1 Packung | – | Bitte prüfen |
  | 500 g Spaghetti | 200 g und 1 Packung | – | Bitte prüfen |
  | 500 g Spaghetti | 600 g und 1 Packung | – | reicht |
  | 1 EL Öl | 1 l | – | Bitte prüfen, nicht ausgewählt |
  | 1 EL Zucker | 1 Stück, 1 g oder ohne Menge | – | Bitte prüfen, nicht ausgewählt |
  | 1 Prise Zimt | nichts | – | „Zimt“ ohne Menge auf die Liste |
  | 1 Prise Zimt | nichts | Zimt, egal wie viel | steht schon auf der Liste, bleibt unverändert |
  | 1,5 Zwiebeln | 1 | – | 1 fehlt (0,5 aufgerundet) |
  | 2 Zwiebeln | – | 1 Netz | Bitte prüfen („steht als 1 Netz auf der Liste“) |
  | 500 g Mehl | – | Mehl ohne Menge | Bitte prüfen, der Tipp setzt 500 g |
  | 500 g Spaghetti | 200 g und 1 Packung | – | nach dem Tipp: 300 g |
  | 2 Zwiebeln | 1 Netz | 1 | Bitte prüfen, der Tipp erhöht auf 2 |
  | 2 Zwiebeln und 100 g Zwiebeln | 5 | – | Bitte prüfen |
  | 500 g Mehl | – | 500 g, abgehakt | reicht |
- **Vorgemerkt:** Der Knopf merkt das Gericht immer vor (ohne Tag, später im Wochenplan verschiebbar), auch wenn alles da ist („Nichts zu kaufen, vormerken“).
  Es zählen alle vorgemerkten Gerichte, ob schon eingekauft oder nicht, bis sie gekocht oder entfernt sind oder ihr Tag vorbei ist, ohne Tag höchstens 14 Tage
  (ab der letzten Änderung der Vormerkung). Ein einfaches „Gekocht“ gibt es deshalb schon in Teil 1, Teil 3 ergänzt das Abziehen vom Vorrat. Bis dahin erinnert
  die Meldung nach „Gekocht“ daran, den Vorrat selbst anzupassen.
- **Nachträglich ändern:** Mehr Portionen tragen nur den Rest nach, weniger Portionen verringern auf der Liste nichts (Hinweis). „Rückgängig“ nimmt neue Einträge,
  erhöhte Mengen und die Vormerkung zurück. Wird ein vorgemerktes Gericht entfernt, bleiben die Einträge auf der Liste (Hinweis).
- **Für die Umsetzung:** `shopping/api.ts` und `pantry/api.ts` bekommen neue Funktionen (dazuzählen, Bestand lesen); die vorhandenen verhalten sich unverändert.
  Eintragen belebt vergessene Artikel wieder. Links ohne „https://“ ergänzt die App. Import kennt `is_staple`. Rechte-Test für die drei Tabellen vor dem Probelauf.
  Rezepte bekommen eine **eigene Zutaten-Erkennung**, die Schnelleingabe des Einkaufs bleibt unverändert (sie liest „1 EL Öl“ als 1 Stück „EL Öl“). Sie versteht
  Esslöffel, EL, Teelöffel, Prisen, Zehen, Msp., „gestr. EL“, ¾ und 3/4; „2–3“ und „gr.“ (Gramm oder groß?) lässt sie prüfen. Küchenmaße werden **vor** `unitBase`
  aussortiert (sonst würde EL mit EL verrechnet). „Ohne Menge“ heißt wirklich ohne: `addToList` würde sonst die übliche Menge des Artikels einsetzen.
- **Haushalt löschen entfernt Fotos (Wunsch 2026-12-25, umgesetzt mit Teil 1):** `household_deletion_files` (0023, Abschnitt 6) und Serverfunktion `homebase-clean-household`.
  Die App merkt sich die Haushalts-ID vor `delete_household`, ruft die Funktion danach auf und versucht es bei Abbruch später erneut. Bei `not_allowed` prüft sie,
  ob der Haushalt noch besteht. Nur eben gelöschte Haushalte, nie rückwirkend. Dialogtext: „Fotos werden endgültig gelöscht“. Danach DATENBANK.md anpassen
  (Wiederherstellen per SQL gilt dann nicht mehr für Fotos). Reihenfolge: Migration, Serverfunktion, App. Ordner „rezepte“ auch in `storageUsage`.
- **Mengenregel:** Die letzten Ergänzungen prüft der Prüfagent beim Bauen von Teil 1 noch einmal (Wunsch 2026-12-25).
- **Grenzen:** Gekauftes, das nicht in den Vorrat eingebucht wird, kennt die App nicht. Wird gekocht, ohne den Vorrat anzupassen, zeigt sie danach zu viel Vorrat an. Tragen zwei Geräte offline dasselbe Rezept ein, kann etwas doppelt stehen.
- **Gemeinsam im Haushalt**, ohne „Nur für mich“; eigene Rezepte im persönlichen Haushalt. Gäste lesen mit.
- **Texterkennung** nur auf dem Gerät, ohne KI-Dienst; immer erst zum Korrigieren. Kein Abruf von Webseiten (Browser erlauben das der App nicht), nur Text und Link.
- Bestehendes ändert sich nur an drei Stellen (leere Spalte an `items`, Fotoordner, „Konto löschen“). Keine Pakete. `LOCAL_DB_VERSION` wird 13.

#### 6.4a Block G: Rezept-Import, Wochenplan, Kochen (Plan vom 2026-12-28, bestätigt am 2026-12-30, umgesetzt am 2026-12-31; Vorschau `docs/vorschau-rezepte-2.html`)
**Hieß früher „Block B“.** **Antworten des Nutzers (2026-12-28):** kein Auslesen von YouTube und keine YouTube-API, nur ein Video-Link. Vorrat erst nach dem
Einkauf reservieren: ja. Keine Fotos von Webseiten.

**Fragen vom 2026-12-30, der Nutzer hat alle vier Empfehlungen übernommen:**
1. Video-Link: eigenes Feld „Video“ neben der Quelle (empfohlen) oder die Quelle mitbenutzen? Mit eigenem Feld kann ein Rezept von einer Webseite zusätzlich ein Video haben.
2. „Vom Vorrat abziehen“ und „Was kann ich kochen?“ nur zeigen, wenn etwas nicht Abgelaufenes im Vorrat steht (empfohlen, weil der Vorrat wahrscheinlich kaum benutzt wird, 7.1 F), oder immer?
3. Alles in einem Block mit einem Hochladen und einer Checkliste (empfohlen) oder in zwei Schritten: erst Import und Wochenplan, dann Kochen?
4. Sicherung einlesen: Geplante Gerichte kommen heute beim Import bewusst nicht mit. Ab jetzt die offenen mit einem Tag ab heute mitnehmen (empfohlen, nie überschreibend und zurücknehmbar wie der übrige
   Import) oder den Wochenplan weiter weglassen?

Der Text unten beschreibt die Empfehlungen.

Gilt zusätzlich zu 6.4. Die Mengenregel oben bleibt Zeile für Zeile gleich. **Ersetzt** aus 6.4 „Kein Abruf von Webseiten“ (Wunsch 2026-12-28).
Keine neue Tabelle, keine Pakete, `LOCAL_DB_VERSION` bleibt 14. Neu: Migration `0027` (eine leere Spalte `recipes.video_url` für den Video-Link, Funktionen zum Zählen und
Erlauben des Imports, dazu eine Zeile in „Konto löschen“, ausgehend vom Stand `0025`), Rückweg in `supabase/notfall/` und Serverfunktion `homebase-import-recipe`. Vorhandene Rezepte bleiben unverändert.

**Teil 1: Rezept-Import**
- „Neues Rezept“ bekommt „Von einem Link“. Danach dasselbe Formular wie bei „Aus Text einfügen“: prüfen, anpassen, speichern. Vorher entsteht nichts. Der Link wird Quelle (ein YouTube-Link wird stattdessen Video-Link).
- **Webseite:** nur strukturierte Rezeptdaten (JSON-LD, schema.org `Recipe`), kein Raten aus dem Seitentext, keine KI. Die Serverfunktion gibt nur Titel, Portionen,
  Zeit, Zutatenzeilen und Schritte zurück, nie die Seite. Jede Zutatenzeile läuft durch die vorhandene Erkennung in der App. Das Foto kommt nicht mit (Urheberrecht).
- **YouTube:** erkannt an der Adresse (youtube.com, youtu.be, Shorts). Es wird nichts abgerufen. Ein geteilter oder eingefügter YouTube-Link öffnet ein neues Rezept mit diesem Link als Video, den Rest trägt
  man selbst ein oder nimmt „Aus Text einfügen“. Jedes Rezept kann einen Video-Link haben, am Rezept steht dann „Video ansehen“. Er öffnet YouTube; in Homebase wird nichts davon geladen, wie bei den
  Links in Notizen. Das Feld nimmt jede http/https-Adresse, von selbst erkannt wird
  nur YouTube. YouTube-Links, die schon als Quelle gespeichert sind, bleiben dort. Der Video-Link kommt mit in Export und Import. Der Rückweg der Migration würde Video-Links löschen, das steht dort als Warnung.
- **Geht es nicht** (keine Rezeptdaten, Seite sperrt Abrufe, offline, Grenze erreicht): klarer Grund, der Link bleibt stehen, „Aus Text einfügen“ übernimmt ihn als Quelle.
- **Teilen-Menü (Android, installierte App):** `share_target` mit GET. Die App nimmt den Link aus allen drei Feldern (Android legt ihn in „text“), entfernt ihn aus der Adresse und öffnet
  den Import ausgefüllt. **Geholt wird erst nach einem Tipp**, damit keine fremde Adresse einen Abruf auslöst. Ohne Link geht der Text an „Aus Text einfügen“. Nicht angemeldet: bleibt
  bis nach dem Anmelden erhalten. Gäste bekommen den Hinweis „nur lesen“. iPhone und iPad können das nicht, dort Link einfügen.
- **Schutz:** Anmeldung beim Auth-Server geprüft, Zwei-Faktor-Regel wie bei `homebase-clean-household`, Schreibrecht im gewählten Haushalt (Gäste nicht). Das prüft eine
  eigene Datenbankfunktion mit übergebener Person (nur für den Server aufrufbar; `can_write` kennt dort niemanden). Höchstens 20 Abrufe je
  Stunde und 60 je Tag und Person. Gezählt wird in der Datenbank **vor** dem Abruf, gleichzeitige Aufrufe nacheinander, in der vorhandenen Tabelle der Einladungsversuche mit eigenem
  Schlüssel `import:<person>` und eigenen Grenzen. Einträge älter als ein Tag löscht der nächste Aufruf, „Konto löschen“ entfernt sie sofort. Nur http/https auf den Standardports, ohne Zugangsdaten in der Adresse. Keine IP-Adressen, kein localhost, keine internen Namen;
  alle aufgelösten Adressen (IPv4 und IPv6, auch IPv4 in IPv6, Link-Local, 100.64/10) müssen öffentlich sein. Höchstens 3 Weiterleitungen, jede neu geprüft. 10 Sekunden für alles, 3 MB entpackt, nur HTML. Keine Cookies und keine Daten der Person.
  Zurückgegebene Felder haben Längengrenzen, auch die Zahl der Zutaten und Schritte ist begrenzt. Der Link kommt per POST, nie in der Adresse. „Interne Adresse“ und „nicht auflösbar“ melden nach außen dasselbe. In den Protokollen stehen nur feste Fehlercodes, nie Adressen oder Inhalte.
  Restlücke: Zwischen Prüfung und Abruf könnte eine Adresse umziehen; weil nur erkannte Rezeptfelder zurückkommen, ist der Nutzen für Angreifer gering.
- `Deno.resolveDns` steht im öffentlichen Quelltext der Supabase-Laufzeit (geprüft 2026-12-30), ist aber nicht dokumentiert. Deshalb **als Erstes** eine kleine Testfunktion ohne Zugriff auf Daten,
  vorher gezeigt und danach wieder entfernt. Läuft es nicht, wird vor dem Bau des Imports über einen fremden DNS-Dienst entschieden. Ohne Auflösung kein Abruf.

**Teil 2: Wochenplan**
- Rezepte bekommen zwei Reiter: „Rezepte | Wochenplan“. Die Woche beginnt am Montag, vor und zurück blättern. Je Tag die geplanten Gerichte in der Reihenfolge Frühstück, Mittagessen,
  Abendessen, Snack und ein Plus. Vorbelegt ist Abendessen. Mehrere Gerichte je Mahlzeit sind erlaubt. Statt eines Rezepts geht freier Text („Reste“, „Essen gehen“).
- Oben „Noch ohne Tag“: das Vorgemerkte. Antippen und Tag wählen verschiebt es, es entsteht kein zweites. Gericht antippen: Rezept öffnen, Tag, Mahlzeit, Portionen, Gekocht, Entfernen.
- **Dasselbe Rezept darf mehrmals geplant sein.** Jede Planung zählt einzeln. Auf der Rezeptseite ist die nächste offene Planung „dieses Gericht“, weitere Planungen desselben Rezepts
  zählen als andere Gerichte. „Gekocht“, „Entfernen“ und Verschieben gelten nur für diese Planung. Doppelt offline Vorgemerktes ohne Tag zählt weiter einmal und wird immer zusammen
  beendet oder verschoben.
- **Wer Anspruch auf Vorrat und Liste hat (Ergänzung zur Rechnung in 6.4):** Als andere Gerichte zählen nur solche, deren Einkauf schon erledigt ist (Knopf am Rezept oder Einkauf für die
  Woche, auch wenn nichts fehlte). Nur geplante beanspruchen noch nichts. Sonst fehlten nach dem Eintragen dieselben 500 g gleich noch einmal, und ein zweiter Tipp trüge sie doppelt ein.
  Bisher Vorgemerktes hat den Anspruch immer schon, für Teil 1 ändert sich also nichts. Technisch: `listed_at` heißt „Einkauf erledigt“ und wird auch gesetzt, wenn nichts fehlte;
  Vorgemerktes ohne Tag gilt immer als erledigt und behält das beim Verschieben. Bei Gerichten mit Tag heben mehr Portionen die Erledigung auf, bis der Rest eingetragen ist.
  Grenze: Lässt man eine Zutat bewusst weg, fehlt sie bei einem anderen Gericht weiter in der Anzeige. Zusammen wird nie mehr eingetragen, als alle Gerichte brauchen.
- **Am Rezept zwei Knöpfe:** „Einplanen“ fragt nach Tag, Mahlzeit und Portionen und beansprucht noch nichts vom Vorrat. „Fehlendes auf die Liste“ bleibt wie heute (merkt ohne Tag vor, wenn das
  Rezept noch nicht geplant ist, sonst gilt es für die nächste offene Planung).
- **Einkauf für die Woche:** alle offenen Gerichte der gezeigten Woche ab heute. Bedarf je Artikel zusammen, Gerichte außerhalb der Woche zählen als andere, gerundet wird
  einmal am Ende. „Bitte prüfen“ ist nicht ausgewählt. Vor dem Eintragen steht die ganze Liste da, abwählbar. Ein „Rückgängig“ für alles. Zweimal tippen trägt nichts doppelt ein, auch nicht Rezeptseite und Woche
  nacheinander in beiden Richtungen (Tests, auch mit demselben Rezept zweimal). Notizen schreibt die Woche je Gericht wie die Rezeptseite, damit sie sich ersetzen statt doppeln.
- **„Heute gibt es …“:** eine Zeile in der Karte „Heute“ (Handy, iPad, PC), mehrere Gerichte darin zusammen. Weg, sobald alles gekocht ist. Ist der Bereich ausgeblendet, fehlt sie.
- **Kalender:** Gerichte an ihrem Tag, ganztägig, nie als Kopie. Schalter „Gerichte“ im Kalender-Menü, je Gerät, anfangs an. Der Personenfilter blendet sie nicht aus.
  Antippen öffnet das Rezept, freier Text den Wochenplan. Verschoben wird nur im Wochenplan.

**Teil 3: Kochen**
- **Kochmodus** (`&modus=kochen`): ein Schritt groß, „Erledigt“ hakt ihn ab und zeigt den nächsten, „Zurück“ den vorigen, Zutaten für die gewählten Portionen jederzeit aufklappbar. Der Bildschirm bleibt an, solange die
  Seite sichtbar ist (iPhone und iPad ab 18.4, sonst Hinweis). Der Stand bleibt auf dem Gerät, bis „Fertig“ oder nach einem Tag. Gäste dürfen ihn nutzen, ohne „Gekocht“.
- **Vom Vorrat abziehen:** nur, wenn etwas davon im Vorrat steht; sonst ist mit „Gekocht“ alles erledigt. Nach „Gekocht“ oder „Fertig“ kommt ein Blatt mit Vorher und Nachher je Artikel, abwählbar, „Abziehen“ oder „Nichts abziehen“. Das Gericht gilt schon mit dem Tipp auf „Gekocht“ als
  gekocht; Schließen heißt „Nichts abziehen“. Kochmodus und Blatt gehören fest zu einer Planung. Ist sie inzwischen gekocht (zweites Gerät, zweiter Tipp), wird nicht noch einmal
  abgezogen, sondern gefragt; ebenso, wenn die nächste Planung erst an einem anderen Tag ist oder das Rezept heute schon gekocht wurde.
  Gerechnet wird nur innerhalb derselben Art; zuerst der Posten, der am frühesten abläuft, dann der älteste; Abgelaufenes nie. Reicht der Vorrat nicht, wird genommen, was da ist.
  „Haben wir immer da“ mit messbarer Menge wird abgezogen, wenn es im Vorrat steht. Küchenmaße, „etwas“ und nicht Vergleichbares stehen unter „Bitte selbst anpassen“. Fällt etwas unter den Mindestbestand, kommt es wie sonst auf die Liste.
  Gerechnet wird beim Tipp mit dem Stand in diesem Moment. Ein „Rückgängig“ stellt Vorrat, Liste und Gericht zurück. Nicht geplante Gerichte gehen genauso.
- **„Was kann ich kochen?“:** Knopf über der Rezeptliste, sobald etwas im Vorrat steht. Gerechnet für die Portionen des Rezepts mit dem, was zu Hause ist, ohne Abgelaufenes. Die Einkaufsliste zählt nicht als
  vorhanden. Was andere Gerichte beanspruchen (Regel oben), geht vom Vorrat ab, soweit es nicht schon auf der Liste steht; dann steht dabei, für welches Gericht. „Haben wir immer da“ gilt als vorhanden. Reihenfolge: alles da, dann nur zu prüfen, dann nach Zahl der fehlenden Zutaten. Innerhalb davon zuerst,
  was bald Ablaufendes verbraucht (3 Tage, wie im Vorrat). Rezepte ohne Zutaten stehen am Ende.

**Später (Wunsch 2026-12-28):** Küchenwecker, Ziehen im Wochenplan, Wochenvorlagen. **Weggelassen:** Rezeptdaten im älteren Microdata-Format.
**Reihenfolge:** Testfunktion für die Adressprüfung → alles bauen und testen → SQL mit Probelauf und Serverfunktion zeigen → nach OK: Migration, Serverfunktion, App. Prüfagent voll bei Datenbank, Rechten, Rechenregeln und Serverfunktion.

### 6.5 Push-Benachrichtigungen (Phase 11)
**Ziel:** ganz abschaltbar und einzeln je Art (Aufgaben, Putzplan, Kalender, Vorrat, Fixkosten/Kündigungsfristen, Essensplan, Haushalt) ·
täglicher Überblick zu einstellbarer Uhrzeit statt vieler Einzelmeldungen · Ruhezeiten · Termin-Erinnerungen mit Vorlauf ·
Haushalts-Ereignisse (z. B. Aufgabe zugeteilt) · Tipp öffnet den passenden Eintrag · Privates nur bei der eigenen Person.

**Bestätigt (2026-12-23):** Push fängt einfach an: zuerst der tägliche Überblick mit Ruhezeiten, danach Termin-Erinnerungen und
Haushalts-Ereignisse.

**Vorschläge:**
- Schalter „Inhalt auf dem Sperrbildschirm zeigen“, denn dort kann jeder mitlesen.
- Grenzen: braucht neue Teile auf dem Server und Internet; auf dem iPad nur, wenn die App auf dem Home-Bildschirm liegt; Meldungen können
  ein paar Minuten später kommen; was nur offline auf einem Gerät eingetragen ist, kennt der Server noch nicht.

### 6.6 Für die ganze App (Vorschlag: mit Phase 6c)
- **Globale Suche** über alle Bereiche, auf dem Gerät, auch offline.
- **„Schnell hinzufügen“** (Plus) auf der Startseite: Einkauf, Aufgabe, Termin, Notiz.
- **Monatliche Erinnerung an einen Export.** Fotos sind nicht dabei.
  **Bestätigt (2026-12-23):** ein Import, der nur ergänzt und nie überschreibt, **vor** dem Finanzplaner.

**Import, Plan bestätigt (2026-12-24):** Homebase-Export (.json), umgesetzt, Handytest bestanden (2026-12-24). Kein Excel, CSV, PDF, keine Kontoauszüge.
- **Entfällt (Wunsch 2027-01-01), früher spätere Idee:** Kalenderdatei (.ics) aus Google, Apple oder Outlook einlesen, einmalig, kein Abgleich. Gleicher
  Ablauf wie beim Homebase-Export; Wiederholungen, die die App nicht kennt, zeigt die Vorschau als „nicht übertragbar“.
- Nur hinzufügen, nie ändern oder löschen. Schon Vorhandenes wird übersprungen, es gilt die heutige Fassung; dieselbe Datei zweimal ergibt nichts doppelt.
- Vorhandene Artikel, Kategorien, Geschäfte und Lagerorte gleichen Namens werden mitbenutzt, nicht angefasst. Einkaufslisten kommen als eigene Liste dazu.
- Nicht dabei: Fotos, Mitglieder, Einstellungen, Verläufe. Privates bleibt privat, Gäste importieren nicht, nichts landet automatisch auf der Einkaufsliste.
- In der App Gelöschtes und vermutlich doppelte Termine zeigt die Vorschau getrennt und ohne Haken. Nur online nach vollständigem Abgleich, alles oder nichts.
- „Import zurücknehmen“ entfernt nur, was seitdem niemand geändert oder benutzt hat.
- **Gemeinsamer Haushalt (Wunsch):** vor dem Speichern noch einmal deutlich nachfragen, mit Name des Haushalts und Anzahl der Einträge.
- Die monatliche Export-Erinnerung kommt beim Import mit; globale Suche und „Schnell hinzufügen“ nach dem Finanzplaner.
- **Spätere Idee (Wunsch 2026-12-24, jetzt nicht bauen):** Fotos in Export und Import, z. B. als ZIP, damit der Export eine vollständige Sicherung ist.

### 6.6a Globale Suche und „Schnell hinzufügen“ (Plan bestätigt und umgesetzt 2026-12-25; Vorschau `docs/vorschau-suche.html`)
- **Ergänzungen des Nutzers:** (1) Sind Finanzbeträge über das Auge verborgen, zeigen auch die Suchtreffer keine Beträge (und keinen Notiztext der Finanzen, darin
  kann einer stehen). (2) Das Suchfeld ist auf der Startseite ein Element wie die Kacheln: ausblendbar und verschiebbar.
- Startseite: Zeile „Überall suchen“ mit Plus. iPad/PC zusätzlich „Suche“ in der Seitenleiste und Taste „/“, Handy oben im Blatt „Alle“.
- Eigene Seite `/suche?q=`, nach Bereich gruppiert. Alle Wörter müssen vorkommen (`searchKey`); Titel zuerst, Erledigtes und Vergangenes zuletzt. Der Treffer zeigt,
  wo das Wort steht. Nur der aktive Haushalt, nur lokal, nur gelesen. Ohne Ausgeblendetes, bei Gästen ohne Finanzen.
- Zurück führt zu denselben Treffern (Aufgeklapptes und Rollstand im Verlauf, `q` per `replace`), auch über den Pfeil in Notizen. Blätter ersetzen ihren Verlaufsschritt.
- Module liefern Treffer und ihren Punkt fürs Plus über das Manifest, nachgeladen. Nie rohe Zeilen: immer über die Funktionen, die Fremdes und Privates
  aussieben; bei Notizen kommt dieser Filter neu dazu (mit Test).
- Gäste: Aufgaben und Vorrat haben kein Leseblatt, ein Treffer öffnet dort die passende Ansicht bzw. den Lagerort.
- Serien: ein Treffer mit dem nächsten Termin (sonst dem letzten), Adresse mit dem ursprünglichen Tag.
- Plus: Einkauf direkt im Blatt (`AddItemBar`, Liste einmal vorbelegt, Vorlagen erst beim Öffnen des Blatts); Aufgabe, Termin, Notiz öffnen ihr leeres Blatt.
- Keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt 12.

### 6.6b Startseite am Handy als Homescreen (freigegeben und gebaut 2026-12-25; Vorschau `docs/vorschau-homescreen.html`)
**Hochladen erst nach eigener Freigabe.** Verhalten in ARCHITEKTUR.md „Startseite“.

Bestätigt vom Nutzer:
- **Nur am Handy** (unter 768 px): Symbole aller Bereiche statt Kacheln, Antippen öffnet den Bereich. **iPad und PC behalten die Startseite mit Kacheln.**
- Begrüßung, Zahnrad, Suche und Plus bleiben. Am Handy fällt „Alle“ weg, die Leiste hat „Start“ plus bis zu vier Bereiche.
- Zahlen nur bei Einkauf, Aufgaben und Kalender, Punkte bei Vorrat und Finanzen, abschaltbar. Karte „Heute“ zuschaltbar.
- **„Heute“ ist eine kleine Pinnwand** (weiße Karte): feste Grundgröße für 3 Zeilen, die heutigen Punkte untereinander mit kleinem Symbol („18:00 Zahnarzt“, „2 Aufgaben offen“, später
  „Essen: Nudelauflauf“). Sie wächst bis 5 Zeilen, darüber steht „+2 weitere“ und öffnet die Übersicht. Sonst „Heute steht nichts an“. Jeder Punkt öffnet seinen Bereich.
- „Startseite bearbeiten“: gedrückt halten und ziehen, aus- und einblenden. Ausgeblendetes lässt sich dort immer wieder einschalten.
- „Alle“ bleibt auf iPad und PC. Die Anordnung wird für Handy und iPad/PC getrennt gespeichert. Die Karte „Heute“ ist anfangs aus.
- **Rezepte** bekommen am Handy ein Symbol und auf iPad/PC eine Kachel. Später gilt das auch für den Essensplan.
- **Bearbeiten direkt auf der Startseite** (Handy, wie am Samsung-Handy): Symbol lange drücken, die Symbole wackeln leicht, ziehen verschiebt, „–“ blendet aus, „+“ holt
  Ausgeblendetes zurück. „Fertig“ oder ein Tipp ins Leere beendet. Der Knopf „Startseite bearbeiten“ öffnet denselben Modus.
- Die **Export-Erinnerung** belegt am Handy keinen Platz: nur ein kleiner Punkt am Zahnrad und in den Einstellungen beim Export.
- **Immer 4 Spalten** am Handy (gewählt 2026-12-25; seit 2026-12-26 wählbar 3, 4 oder 5, siehe 6.6c).
- **iPad und PC (2026-12-25; seit 2026-12-26 drei feste Größen, siehe 6.6c): alle Kacheln gleich groß** in einem einheitlichen Raster. Was nicht passt, wird mit „… weitere“ gekürzt, keine Kachel wird größer. „Heute“ gibt es dort
  als Kachel im selben Raster, mit eigenem Schalter, anfangs aus.

Umsetzung:
- **Warum „Alle“ auf iPad/PC bleibt:** Ohne „Alle“ wäre ein Bereich, der aus der Seitenleiste genommen ist und keine sichtbare Kachel hat, nur noch über
  „Seitenleiste anpassen“ zurückzuholen (die Suche listet keine Bereiche).
- **Eigene Felder fürs Handy** in `profiles.settings.layout` (Reihenfolge, Ausgeblendetes, Zahlen, Karte „Heute“). `tileOrder` und `hiddenTiles` gelten dann nur noch für die
  Kacheln auf iPad/PC und bleiben unverändert. Beim ersten Mal sind am Handy alle Symbole sichtbar.
- Was zählt: Einkauf = offene Einträge aller Listen; Aufgaben = heute fällig und überfällig, meine und nicht zugeteilte (wie die Kachel); Kalender = Termine heute; Vorrat = etwas läuft
  bald ab oder ist abgelaufen; Finanzen = Frist naht (wie der Hinweis im Bereich), nie Beträge. Immer nur der aktive Haushalt, über dieselben Funktionen wie die Kacheln.
- Pinnwand „Heute“: je Termin eine Zeile (ganztägig zuerst, dann nach Uhrzeit; schon beendete fallen weg), eine Zeile für alle Aufgaben, später eine fürs Essen. Zeilen 44 px, damit man sie sicher
  trifft. Mehr als 5 Punkte: 4 Zeilen und „+N weitere“ als fünfte. Gekürzt werden nur Termine, Aufgaben und Essen bleiben sichtbar. Die Übersicht ist ein Blatt „Heute“ mit allen Punkten.
- Suche am Handy fest, nicht ausblendbar.
- **Langes Drücken** gegen Antippen und Scrollen: 500 ms ruhig halten startet das Bearbeiten, und derselbe Finger kann gleich weiterziehen. Bewegt er sich vorher mehr als 10 px, ist es
  Scrollen, und es passiert nichts. Kürzer = Antippen, öffnet den Bereich. Nach langem Drücken löst das Loslassen kein Öffnen aus. Das Menü des Browsers für Links bleibt
  auf den Symbolen aus. Im Bearbeiten-Modus öffnet Antippen nie einen Bereich, und die Seite scrollt weiter, solange kein Symbol gehalten wird.
- Beim Wechsel in den Modus **verrutscht nichts**: Der Kopf behält seine Höhe, Haushalt, Suche und „Heute“ werden nur blass und sind gesperrt. Die Symbole werden beim Verschieben nicht
  neu aufgebaut, sonst verlöre der Finger seines.
- „–“ ist 24 px groß zu sehen, die Tippfläche hat 44 px. „+“ erscheint nur, wenn etwas ausgeblendet ist. Zahlen und Punkte sind währenddessen weg. Zurück-Taste und Esc beenden auch.
- **„Bewegungen reduzieren“** schaltet das Wackeln ab, „–“ und die Überschrift zeigen den Modus trotzdem. Kein Wackeln im Hintergrund.
- Verschieben auch ohne Ziehen (antippen, dann „Davor“/„Dahinter“), auch für Tastatur und Vorlesen. Zahlen, „Heute“ und „Leiste anpassen“ liegen im Modus unten hinter einem Knopf;
  „Leiste anpassen“ steht auch weiter in den Einstellungen.
- **Rezepte-Kachel** (iPad/PC): die drei zuletzt angesehenen Rezepte, Tipp öffnet sie, darunter „+ Neues Rezept“ (nicht für Gäste). „Zuletzt angesehen“ merkt sich nur dieses Gerät je Haushalt,
  im Haushalt sieht es niemand; am Rezept selbst wird nichts gespeichert, Abmelden löscht es. Noch nichts angesehen: die neuesten Rezepte. Gelöschte fallen heraus. In einer schon eigenen Anordnung erscheint die Kachel am Ende.
- **Essensplan** (mit Rezepte Teil 2): eigener Bereich mit Symbol und Kachel. Dann zeigt seine Kachel „Heute gibt es …“ und die Rezepte-Kachel nur Rezepte. Im Plan von Teil 2 festlegen.
- **Platz:** Mit 4 Spalten (Symbole 56 px) passt 360 × 780 samt Haushalts-Wechsler und voller Karte „Heute“ ohne Scrollen.
- **Export-Erinnerung am Handy:** Punkt am Zahnrad mit Vorlesetext („Einstellungen, Export fällig“), unabhängig vom Schalter für Zahlen und Punkte. In den Einstellungen trägt die Zeile
  „Daten exportieren“ denselben Punkt und „Wieder Zeit für einen Export“. Im Blatt dazu steht „Später“ (eine Woche Ruhe), das am Handy sonst wegfiele. Der Punkt geht erst nach Export,
  „Später“ oder Abschalten der Erinnerung weg, nicht durch bloßes Öffnen. Rechnung und Speicherort bleiben. iPad/PC behalten den Hinweis auf der Startseite.
- In den Einstellungen → Bereiche auf diesem Gerät Abgeschaltetes steht in „Startseite bearbeiten“ ebenfalls, mit Weg dorthin.
- Keine DB-Änderung, keine Pakete. DESIGN.md: Die Regel „keine Zahlen“ gilt weiter für Kacheln, nicht für die Symbole.

### 6.6c Symbolgröße, Seitenleiste und Kachelgrößen (Plan vom Nutzer bestätigt 2026-12-26, Teil 1 gebaut; Vorschau `docs/vorschau-startseite-groessen.html`)
**Wünsche des Nutzers (2026-12-26):** Symbolgröße am Handy in festen Stufen; Seitenleiste auf iPad/PC bearbeiten wie den Handy-Homescreen („Einstellungen“ fest unten);
Kacheln auf iPad/PC genauso bedienen, dazu Größen in festen Stufen. Größere Kacheln zeigen sinnvoll mehr, vor allem in der Breite. Startgrößen vorbelegt. Handy und iPad/PC
getrennt, „Bewegungen reduzieren“ gilt, möglichst keine DB-Änderung. **Änderung des Nutzers bei der Bestätigung: Finanzen starten bei allen „Klein“**, damit auf einem
herumliegenden iPad nicht gleich Abbuchungen zu sehen sind; der Kalender darf breit starten. Ersetzt „immer 4 Spalten“ und „alle Kacheln gleich groß“ aus 6.6b.

**Handy, Symbole pro Reihe:** 3, 4 (Vorgabe) oder 5, im Bearbeiten-Modus unten unter „Pro Reihe“. Gemessen bei 360 px: Felder 109, 82 und 66 px breit, Symbole 72, 56 und 48 px,
Schrift 15, 14 und 12,5 px. Alle drei bleiben bedienbar, die Flächen von „–“ überschneiden sich nicht. 6 pro Reihe gibt es nicht: Namen und „–“ passen dann nicht mehr.

**Seitenleiste (iPad/PC):** Bereich lange drücken oder „Alle“ → „Leiste anpassen“. Ziehen, „–“, „+“, „Fertig“; antippen zeigt „Höher“/„Tiefer“ (auch für die Tastatur).
„Start“, „Suche“, „Alle“ und „Einstellungen“ sind fest. Die schmale Leiste (iPad hochkant) klappt beim Bearbeiten über der Seite auf, der Inhalt verrutscht nicht.
Startseite und Leiste werden nie gleichzeitig bearbeitet.

**Kacheln (iPad/PC):** lange drücken oder „Startseite bearbeiten“. Ziehen, „–“, „+“, „Fertig“. Größe über die Auswahl „Klein | Breit | Groß“ in der Kachel oder durch Ziehen an der
rechten Kante bzw. Ecke; antippen zeigt „Davor“/„Dahinter“, in der App auch per Tastatur. „Fertig“ bleibt beim Scrollen oben stehen. Ein Rahmen zeigt vorher, auf welche Stufe sie einrastet. Klein 1×1 (348 px hoch, wie heute), Breit 2×1, Groß 2×2 (712 px). Die Zeile mit der Suche hat keine Größe.

| Bereich | Klein | Breit | Groß | Start |
|---|---|---|---|---|
| Einkauf | Listen wie heute | zwei Listen nebeneinander mit offenen Einträgen | vier Listen mit Einträgen | Klein |
| Aufgaben | heute fällig | links heute, rechts die nächsten 7 Tage | dazu Putzplan und Aufgaben ohne Termin | Klein |
| Kalender | nächste Termine | vier Tage nebeneinander | Monat, darunter die vier Tage | Breit |
| Vorrat | Lagerorte | dazu „Läuft bald ab“ | dazu „Nachkaufen“ in zwei Spalten | Klein |
| Notizen | Titel der angehefteten | drei Zettel mit Text | sechs Zettel | Klein |
| Finanzen | nur frei verfügbar (Wunsch 2026-12-26: Abbuchungen erst ab Breit) | links frei verfügbar und nahende Kündigungsfristen, rechts die Abbuchungen | dazu Einnahmen, Ausgaben und Diagramm „Ausgaben der nächsten 12 Monate“ | Klein |
| Rezepte | drei Namen | drei Karten mit Foto und Dauer | sechs Karten | Klein |
| Heute | Termine und Aufgaben in Kurzform | links Termine, rechts Aufgaben | gibt es nicht | Klein, anfangs aus |

- Was nicht passt, endet weiter mit „… weitere“. Nur eine Liste oder Notiz vorhanden: Sie bekommt die ganze Breite, keine leere Spalte.
- Einträge in der Einkauf-Kachel öffnen die Liste, abgehakt wird dort nicht (sonst hakt man beim Vorbeiwischen ab).
- Finanzen: eigener und gemeinsamer Topf nie vermischt, das Diagramm gehört zum oben gezeigten Topf. „Beträge verbergen“ blendet auch das Diagramm aus. Gäste sehen keine Finanzen.
- Privates bleibt privat: dieselben Abfragen wie die Kacheln heute, immer nur der aktive Haushalt.

**Haken:**
1. **Lücken:** Ab rund 1176 px Breite (großes iPad quer, PC) passen drei Spalten nebeneinander. Zwei breite Kacheln passen dort nicht in eine Reihe. Kleine Kacheln rücken automatisch in Lücken nach, stehen dann
   also manchmal weiter vorn als in der gewählten Reihenfolge. Fehlen kleine, bleibt eine Lücke.
2. **iPad hochkant und kleinere iPads quer** (z. B. 1080 oder 1133 px) haben zwei Spalten: Breit füllt die ganze Zeile, Groß fast den ganzen Bildschirm.
3. **Eine Einstellung für iPad und PC gemeinsam.** Getrennt je Gerät wäre möglich, müsste man dann aber überall einzeln pflegen.
4. **Wenig Inhalt:** Groß wirkt bei nur zwei Notizen oder Rezepten leer.
5. **Mit dem Update** wird nur der Kalender bei allen Mitgliedern breit, solange sie keine Größe gewählt haben. Reihenfolge und Ausgeblendetes bleiben, gespeichert wird dabei nichts.
6. **Mehr zu sehen heißt mehr für andere zu sehen:** Notizen zeigen in Breit und Groß den Text, auch von privaten Notizen; Finanzen zeigen in Groß Einnahmen und Ausgaben. Beides nur nach
   eigener Wahl, nie durch das Update.
7. **5 pro Reihe:** kleinere Namen; auf sehr schmalen Handys (320 px) enden lange mit „…“. Bei 3 pro Reihe mit Karte „Heute“ muss man auf kleinen Handys eventuell scrollen.

**Umsetzung:** keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt. Zwei neue Felder in `profiles.settings.layout`: `phoneColumns` und `tileSizes` (nur selbst gewählte
Größen), mit eigenem Zeitstempel für den Abgleich (SYNC.md 4g; ändern zwei Geräte fast gleichzeitig Größen, gilt die neuere Fassung). Verhalten in ARCHITEKTUR.md „Startseite“,
Regeln in DESIGN.md. Zwei Teile: **Teil 1** Symbolgröße, Seitenleiste, Kacheln bearbeiten und Größen samt Kalender und Finanzen in allen
drei Größen (die übrigen zunächst nur klein); **Teil 2** Breit und Groß für die anderen Bereiche. Beide erst zusammen oder einzeln hochladen, wie der Nutzer möchte.

### 6.6d Block A: Startseite am Handy überarbeiten, Kachelgrößen Teil 2 (Plan bestätigt und umgesetzt 2026-12-26; Vorschau `docs/vorschau-startseite-block-a.html`)
**Wünsche des Nutzers (2026-12-26):** Startseite harmonisch, logisch, einfach und so persönlich anpassbar wie möglich.
1. Begrüßungssprüche fallen weg, nur das Datum bleibt; Datum, Haushalt und Zahnrad (mit Export-Punkt) in einer ruhigen Kopfzeile, zwei Varianten zeigen.
2. Untere Leiste am Handy fällt ganz weg. Jede Bereichsseite hat oben ein Haus-Symbol zum Start, die Zurück-Geste führt ebenfalls dorthin. iPad/PC behalten die Seitenleiste.
3. „Heute“, Suchleiste und „Schnell hinzufügen“ sind normale Elemente: verschieben, ausblenden; „Heute“ kompakt oder ausführlich.
4. Lange ins Leere drücken startet das Bearbeiten. Symbol lange drücken öffnet ein kleines Menü (Größe, Ausblenden, Startseite bearbeiten); bewegt sich der Finger dabei, beginnt gleich
   das Verschieben. Kurz vibrieren, wo es geht; „Bewegungen reduzieren“ gilt.
5. Jedes Symbol als „Symbol“ oder „Widget“ mit sinnvollem Inhalt; mit Widgets darf die Seite scrollen.
6. Im Bearbeiten-Modus „Auf Standard zurücksetzen“.
7. Kurze, verständliche Namen in allen Menüs und Einstellungen.

Dazu Breit und Groß für Einkauf, Aufgaben, Vorrat, Notizen und Rezepte nach der Tabelle in 6.6c. Anordnung für Handy und iPad/PC bleibt getrennt.

**Entscheidungen des Nutzers (2026-12-26):** Kopfzeile A. Wölkchen nur bei Problemen. Begrüßung fällt auch auf iPad/PC weg, dort ist das Datum die Überschrift. Es fällt **nur** der Name für die
Begrüßung weg: Der Anzeigename im Haushalt und seine Einstellung bleiben unverändert. Haus-Symbol oben links. Dazu die Regel „Luft“ (DESIGN.md §3): Ruhe und Lesbarkeit vor möglichst viel ohne Scrollen.

**Im Einzelnen**
- **Kopfzeile:** A) eine Zeile „Sa, 26. Dezember [Familie ▾] … Zahnrad“; B) kleines Datum, darunter der Haushalt groß als Titel mit Pfeil. Gewählt: A. Lange Namen brechen um (nie „…“).
  Mit nur einem Haushalt gibt es keine Kapsel (A) bzw. steht „Zuhause“ da (B).
- **Wölkchen (Abgleich) am Handy nur noch, wenn etwas zu sagen ist:** offline, Fehler, Sitzung abgelaufen oder noch nicht übertragen; antippen gleicht wie heute ab. Sonst ist der Platz neben dem
  Zahnrad leer. „Jetzt abgleichen“ und der Stand bleiben in den Einstellungen, der automatische Abgleich läuft wie bisher. Ändert die Regel „Sync-Status immer sichtbar“ in DESIGN.md.
- **„Heute“:** nur Termine und Aufgaben wie bisher, nie Abbuchungen. Kompakt = eine Zeile mit dem nächsten Punkt und der Zahl der weiteren. Ausführlich = heutige Karte mit drei bis fünf Zeilen, das ist die
  Vorgabe: Wer die Karte schon eingeschaltet hat, sieht sie unverändert. Ob sie zu sehen ist, steht weiter in `phoneToday`; sie ist anfangs aus.
- **Gäste** sehen „Neu“ nicht (sie können nichts eintragen) und keine Finanzen, wie heute.
- **Raster:** Symbole wie bisher in 3, 4 oder 5 Spalten. Ein Widget ist zwei Reihen hoch und zwei Spalten breit (bei 5 Spalten drei). Suchleiste und „Heute“ gehen über die ganze Breite, die Suche gibt es
  auch als Symbol. „Schnell hinzufügen“ wird das Symbol „Neu“. Lücken füllt das nächste passende Symbol.
- **Widgets:** Einkauf: offene Einträge der zuletzt benutzten Liste. Aufgaben: heute fällig. Kalender: nächste Termine. Vorrat: läuft bald ab. Notizen: angeheftete, nur Titel. Finanzen: nur
  „Frei verfügbar“, „Beträge verbergen“ gilt, Gäste sehen nichts. Rezepte: zuletzt angesehen (merkt sich nur dieses Gerät, Ansehen speichert nichts am Rezept). Ein Widget ist als Ganzes eine
  Tippfläche und öffnet den Bereich, abgehakt wird dort nichts. Alles startet als Symbol, Widgets gibt es nur nach eigener Wahl.
- **Zurück:** schließt zuerst ein offenes Blatt oder eine Detailansicht, dann führt es zum Start. Aus einem Suchtreffer führt es zur Suche zurück, das Haus immer zum Start. Technisch: „Start“ liegt am
  Handy immer unter dem Bereich im Verlauf. Springt man von einem Bereich in den anderen, ersetzt der neue den alten; öffnet man die App direkt in einem Bereich (Link, Neuladen), legt sie den Start
  darunter. Nach dem Haus führt Zurück nicht wieder in den Bereich, sondern aus der App.
- **Ohne Gesten erreichbar:** „Startseite bearbeiten“ bleibt als Zeile unter den Symbolen und in den Einstellungen. Im Bearbeiten-Modus antippen: Größe, „Davor“, „Dahinter“.
- **Zurücksetzen** fragt einmal nach und betrifft nur die Anordnung am Handy (auch Symbole pro Reihe und Zahlen) bzw. auf iPad/PC, nie Daten.
- **Abstände:** Meldungen, Installationshinweis, Knopf in den Finanzen und Seitenende rechnen heute mit der Leiste und rücken nach unten.
- **Bestehende Anordnungen** bleiben: Suche oben, „Heute“ wie eingestellt darunter, „Neu“ am Ende. Beim Ansehen wird nichts gespeichert.

**Neue Namen:** „Zahlen, Heute und Leiste“ entfällt (übrig bleibt der Schalter „Zahlen an den Symbolen“) · „Pro Reihe“ → „Symbole pro Reihe“ · „Startseite und Leiste“/„Startseite & Leiste“ → „Startseite“ (iPad/PC „Startseite und Seitenleiste“) ·
„Seitenleiste anpassen“/„Leiste anpassen“/„Leiste bearbeiten“ → „Seitenleiste bearbeiten“ · „Leiste am Handy anpassen“/„Leiste unten anpassen“ entfallen · „Bereiche abschalten“ → „Bereiche auf diesem Gerät“ ·
„Bereich hinzufügen“/„Kachel hinzufügen“ → „Zur Startseite hinzufügen“ · „Schnell hinzufügen“ → „Neu“ · „Name für die Begrüßung“ entfällt.

**Haken:**
1. Ohne Leiste kostet der Wechsel zwischen zwei Bereichen einen Tipp mehr, und das Haus oben links ist mit einer Hand schwer zu erreichen. Die Zurück-Geste gleicht das auf Android aus.
2. Vibrieren können nur Android-Browser, iPhone und iPad nicht.
3. Widgets zeigen Inhalte, die andere beim Draufschauen lesen können.
4. Bei 3 und 5 pro Reihe passen zwei Widgets nicht nebeneinander, nur bei 4.
5. Sind auf großen iPads quer alle Kacheln breit oder groß, bleibt die dritte Spalte leer (6.6c, Haken 1).
6. Das iPad mini hochkant (744 px) zählt wie bisher als Handy: Es bekommt die Handy-Startseite mit Haus-Symbol und keine Seitenleiste.

**Ehrliche Einschätzung, was anders wäre:** Widgets sparsam einsetzen (zwei bis drei), sonst wird aus der ruhigen Startseite wieder eine lange Seite. Nicht das ganze Startbild
mit Schaltern füllen: Alles, was man selten braucht, steht nur im Bearbeiten-Modus. Stört der Weg nach oben links im Alltag, wäre ein kleines Haus unten links die Alternative, erst nach dem Praxistest.

**Umsetzung:** keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt. Neues Feld `phoneSizes` in `profiles.settings.layout`; `phoneOrder`/`phoneHidden` nehmen `search`, `today` und `add` auf.
`bar` und `name` bleiben im Profil unangetastet, werden aber nicht mehr benutzt.

### 6.6e iPad wie Handy, Handy nur hochkant (Plan bestätigt und umgesetzt 2026-12-26; Vorschau `docs/vorschau-ipad.html`)
**Wünsche des Nutzers (2026-12-26):** Auf dem iPad funktioniert alles 1:1 wie am Handy (Homescreen mit Symbolen und Widgets, langes Drücken, Kopfzeile A, Haus-Symbol statt Seitenleiste, keine untere Leiste).
Seitenleiste und Kacheln gibt es nur noch am PC. Der zusätzliche Platz wird genutzt (mehr Symbole pro Reihe, größere Widgets, auch quer), mit genug Luft. Am Handy läuft die App nur hochkant, das iPad darf sich drehen.
**Ergänzung bei der Freigabe (2026-12-26):** Wirklich 1:1, also auch **keine zweigeteilten Ansichten** in den Bereichen (z. B. Listen links, Artikel rechts). Jeder Bereich sieht aus wie am Handy, nur mit mehr Luft und Breite.
Die Vorschau zeigt den Einkauf quer noch zweispaltig, das gilt nicht.

**Festgelegt**
- **Was ist ein iPad?** Das Gerät entscheidet, nicht die Breite: iPads (auch mit Tastatur oder Maus, auch das mini) und Android-Tablets. Alles andere ist ein PC, auch ein Windows-Notebook mit Touch. Ein schmales
  Fenster am PC zeigt weiter die Handy-Fassung. Im geteilten Bildschirm (Split View) gelten am iPad bei wenig Breite die Spalten und Formen vom Handy.
- **Raster:** hochkant 5, 6 oder 7 Symbole pro Reihe (Vorgabe 6), quer automatisch zwei mehr. Symbole 72 px, bei der engsten Stufe 64 px.
- **Formen:** Symbol, Widget (2 × 2 Felder), dazu nur am iPad Breit (4 × 2) und Groß (4 × 4). „Heute“ ausführlich ist so groß wie Breit, kompakt eine Zeile. Jedes Widget bleibt eine einzige Tippfläche.
  Finanzen: Widget nur „Frei verfügbar“, Abbuchungen erst ab Breit. „Beträge verbergen“ und die Regeln für Gäste gelten überall.
- **Bereiche:** einspaltig wie am Handy, mittig und höchstens 896 px breit, oben links das Haus, Wölkchen nur bei Problemen, Zurück wie am Handy, Einstellungen über das Zahnrad.
- **Anordnung getrennt** (bestätigt): Das iPad folgt anfangs der Anordnung am Handy. Mit der ersten eigenen Änderung am iPad wird daraus eine eigene. „Wie am Handy anordnen“ stellt den Anfang wieder her.
  Hochkant und quer teilen sich eine Anordnung. Die Kacheln und die Seitenleiste, bisher für iPad und PC gemeinsam gespeichert, bleiben unverändert und gelten nur noch am PC.
- **Hochkant am Handy:** Installierte App auf Android: Angabe `orientation: portrait` im Manifest, die App dreht sich nicht mehr. Chrome-Tab: Sperren geht nur im Vollbild, deshalb ein Hinweis „Bitte dreh dein Handy“.
  iPhone (Tab und Home-Bildschirm): Safari kann es nicht sperren, dort derselbe Hinweis. Der Hinweis liegt über der Seite, darunter bleibt alles stehen. Er richtet sich nach der Haltung des Geräts, nicht nach dem
  Fenster, sonst löste ihn die Tastatur aus. Das iPad bekommt vorsorglich ein Manifest ohne diese Angabe, falls Safari sie einmal beachtet.

**Haken:** Zwischen zwei Bereichen am iPad braucht es ohne Seitenleiste einen Tipp mehr. Abhaken direkt in den Kacheln entfällt am iPad. Schon installierte Handy-Apps übernehmen die Sperre erst, wenn Chrome die App
im Hintergrund erneuert (kann ein paar Tage dauern, sonst neu installieren). Android-Tablets sperren sich als installierte App je nach Version ebenfalls hochkant.

**Umsetzung:** keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt. Neue Felder `pad…` in `profiles.settings.layout`. Beim Ansehen wird nichts gespeichert.

### 6.7 Kleiner Schritt vor dem Kalender (5d, umgesetzt 2026-12-23)
- **Einstellungen aufräumen:** getrennte Gruppen mit Überschrift und eigener Karte: Konto, Haushalte & Mitglieder, Darstellung,
  Startseite & Leiste, Benachrichtigungen, Daten & Export, Über die App. Gewählt: Entwurf A in `docs/vorschau-einstellungen.html`.
- **Begrüßung** unter dem Datum mit Namen und lockeren Sprüchen, höchstens drei Wörter vor dem Namen. Tageszeiten: 5–11, 11–17, 17–22
  und 22–5 Uhr. Der Spruch wechselt einmal je Tageszeit, nicht beim Neuladen. Neue Sprüche: `greeting.*` in `de.ts`, mit `|` getrennt.
  Seit 2026-12-25 höchstens 14 Zeichen (Test), damit sie mit Namen am Handy in eine Zeile passen.
- **Notizen: einfache Tabellen** anlegen und ausfüllen, Zeilen und Spalten hinzufügen und löschen, am Handy seitlich wischbar und gut
  bedienbar. Vorhandene Notizen bleiben unverändert.
- **Notizen: Unterstreichen** als weiterer Knopf.

### 6.8 Anhänge in Notizen (5e, vor dem Kalender; Plan bestätigt und umgesetzt 2026-12-23)
**Wunsch (2026-12-23):** Fotos aus der Galerie und direkt mit der Kamera, verkleinert, im Text oder als Anhang darunter · Videos nur als
Link · Dateien wie PDF nur, wenn sinnvoll · keine sensiblen Dokumente.

**Ausdrücklich bestätigt:** 1600 px, keine PDFs, Videos nur als Link, eigener privater Ordner je Person. Vor dem Bauen zeigt Claude das SQL.

**Einzelheiten:**
- **Fotos im Text**, jedes auf einer eigenen Zeile, dort, wo man gerade schreibt. Kein zweiter Bereich darunter: Wer Fotos unten haben
  möchte, setzt sie ans Ende. Ein Knopf „Foto“ mit „Foto aufnehmen“ und „Aus Galerie wählen“ (Korrektur 2026-12-23: Das Handy bot sonst nur die Galerie an). Höchstens 20 Fotos je Notiz.
- **Größe:** längste Seite 1600 px statt 800 px wie bei den Artikelfotos, damit Schrift auf dem Foto lesbar bleibt. Aufnahmeort und andere
  Zusatzdaten fallen beim Verkleinern weg.
- **Speicher (geschätzt, 1 GB kostenlos):** 1600 px rund 200–400 KB, also etwa 2.500–5.000 Fotos; 800 px rund 50–100 KB, also etwa
  10.000–20.000. Dazu eine Anzeige „Fotos belegen … MB“ in den Einstellungen.
- **Videos:** nur ein anklickbarer Link, kein eingebetteter Player (der lädt schon beim Ansehen Daten des Anbieters).
- **PDF und andere Dateien weglassen:** Sie lassen sich nicht verkleinern (oft 1–10 MB), brauchen eine eigene Anzeige, und gerade dort
  landen leicht Verträge und andere sensible Dokumente. Ersatz: ein Foto der Seite oder ein Link. Nachrüsten geht später.
- **Offline:** Ein neues Foto ist sofort sichtbar und wird später hochgeladen (vorhandene Warteschlange, SYNC.md 7a). Fotos der anderen
  sind offline da, wenn sie auf diesem Gerät schon einmal geladen wurden; sonst steht dort ein Platzhalter.
- **„Nur für mich“:** Heute darf jedes Mitglied jede Datei des Haushalts lesen. Fotos privater Notizen bekommen deshalb einen eigenen
  Ordner je Person mit eigener Regel auf dem Server. Umstellen auf „Für alle“ kopiert die Fotos in den gemeinsamen Ordner; zurück auf
  „Nur für mich“ kopiert sie in den eigenen, die gemeinsamen werden gelöscht (nach 7 Tagen, wie bei allen Bildern).
- **Konto löschen, Austritt:** private Fotos werden mitgelöscht (Serverfunktion erweitern). Der Export enthält weiter keine Fotos.
- **Nötig:** eine Migration nur für die Ordner-Regeln (keine neue Tabelle, das Foto steht als Verweis im Text), Rechte-Test „privat bleibt
  privat“ auch für Dateien. Vorhandene Notizen und Bilder bleiben unverändert. Ältere App-Versionen zeigen solche Notizen im einfachen Textfeld.

### 6.9 Aufgaben und Putzplan (Block C im Fahrplan; **bestätigt am 2026-12-30 mit allen vier Empfehlungen, umgesetzt am 2026-12-30**; Vorschau `docs/vorschau-aufgaben-putzplan.html`)
Keine neuen Pakete, keine Serverfunktion. Nur der Wochendienst braucht die Datenbank (Migration `0025`, eine neue Tabelle; SQL wird vorher gezeigt, mit Probelauf und Rückweg).
Vorhandene Aufgaben, Bereiche, Häkchen und Einteilungen werden nicht umgeschrieben.

**Teil 1: Aufgaben einfacher**
- Der Bereich zeigt nur noch Aufgaben, ohne Reiter. Drei Ansichten: „Heute“ (überfällig und heute), „Alle“ (alles Offene nach Datum, auch „Demnächst“), „Erledigt“. Alte Adressen führen weiter ans Ziel.
- Filter nach Kategorie nur in „Alle“ und nur mit Kategorien, die benutzt werden. „Meine“ bleibt überall, die Suche bleibt immer sichtbar (Wunsch vom 2026-12-22).
- Blatt: zuerst Titel, Wann, Wiederholen, Wer, „Nur für mich“. Unter „Mehr“: Uhrzeit, Notiz, Kategorie und die Einzelheiten der Wiederholung. „Mehr“ ist von selbst offen, wenn dort etwas eingetragen ist.
- Unten in „Heute“ steht eine Zeile zum Putzplan, wenn dort etwas für mich ansteht. Putzaufgaben stehen nicht zwischen den Aufgaben.

**Teil 2: Putzplan als eigener Bereich** (`/putzplan`, eigenes Symbol, eigene Farbe)
- „Diese Woche“ (überfällig, bis Sonntag, diese Woche erledigt) und „Bereiche“ (wie bisher je Raum, mit Verlauf). Räume verwaltet man dort.
- Eigene Kachel (PC, alle Größen), eigenes Symbol mit Zahl, Widget und eine Zeile in der Karte „Heute“. Verschieben, entfernen und ausblenden wie jeder Bereich. Aufgaben zählen keine Putzaufgaben mehr mit.
- Suche, „Neu“ und Kalender unterscheiden beides. Ist ein Bereich auf dem Gerät ausgeblendet, fehlt er auch im Kalender.
- Dieselben Tabellen wie bisher (`tasks`, `task_categories`, `task_completions`), neuer Modulordner nur für die Oberfläche.

**Teil 3: Wochendienst** (freiwillig, anfangs aus)
- Eine Reihenfolge für den Haushalt, gewechselt wird montags. Die Person der Woche ergibt sich aus dem Kalender, niemand muss dafür etwas abhaken.
- Gilt nur für gemeinsame Putzaufgaben, bei denen niemand eingetragen ist. Feste Personen und „Reihum“ je Aufgabe gehen vor. In den Aufgaben selbst wird dafür nichts gespeichert, Ausschalten stellt alles wieder her.
- Künftige Putzaufgaben zeigen die Person ihrer Woche. Überfälliges gehört der Person, die jetzt dran ist (Frage 2).
- Einspringen geht wie bisher: Jedes Mitglied kann abhaken. Gäste und Ausgetretene werden übersprungen, die Wochen der anderen verschieben sich dadurch nicht.
- Einstellen dürfen alle Mitglieder außer Gästen. Neue Tabelle mit einer Zeile je Haushalt (Reihenfolge, Startwoche, an/aus), RLS und Realtime nach Vorlage, `LOCAL_DB_VERSION` 14.
- Noch nicht aktualisierte Geräte zeigen diese Putzaufgaben bis zum Update ohne Person.

**Bewusst weggelassen:** einzelne Woche tauschen, Wechsel alle zwei Wochen, Punkte oder Statistik, Erinnerungen (Block H), Umgestaltung des Aussehens (Phase 2).

**Fragen (beantwortet am 2026-12-30: überall gilt die Empfehlung, sie steht zuerst)**
1. Wochendienst wie in Teil 3 · oder nur das vorhandene „Reihum“ je Aufgabe (dann ohne Datenbank-Änderung).
2. Überfälliges aus der Vorwoche: geht auf die neue Person über · oder bleibt bei der Person, die dran war.
3. Putzplan in „Aufgaben → Heute“: eine Zeile · oder die Putzaufgaben mitten in der Liste · oder gar nicht.
4. Seltene Felder unter „Mehr“ · oder alles sichtbar wie bisher.

**Tests:** Logik (Wochenwechsel, Jahreswechsel, Zeitumstellung, Ausgetretene, Gäste, fest und reihum vor Wochendienst, keine doppelte Zählung, alte Adressen, zwei Offline-Geräte), Rechte-Test für die neue Tabelle,
Browser (375, 820, 1280 px, auch Gast und offline) mit erfundenen Konten, Prüfagent voll.

### 6.10 Notizen: Zeichnen, Links, Farben (Block D im Fahrplan; **Plan bestätigt am 2026-12-30** mit allen vier Empfehlungen und drei Ergänzungen, siehe unten; Vorschau `docs/vorschau-notizen.html`)
Keine neuen Pakete, keine Serverfunktion. Nur die Farbe braucht die Datenbank (Migration `0026`, eine neue Spalte; SQL wird vorher gezeigt, mit Probelauf und Rückweg).
Vorhandene Notizen werden nicht umgeschrieben. Öffnen und Ansehen speichert weiterhin nie etwas.

**Teil 1: Zeichnen**
- Knopfreihe beim Schreiben in einer Zeile: Überschrift, Fett, Unterstreichen, Liste, Abhaken, Link, Plus. Hinter dem Plus: Zeichnung, Foto aufnehmen, Aus Galerie wählen, Tabelle.
- Zeichenblatt im Vollbild, 3:4 hochkant, immer helles Papier (auch im dunklen Design): Stift, Textmarker, Radierer, drei Strichstärken, sechs Farben, Rückgängig und Wiederholen. Finger, Maus und Stift.
  Sobald ein Stift benutzt wird, zeichnet der Finger nicht mehr mit (Handballen). Schließen mit Ungespeichertem fragt „Änderungen verwerfen?“.
- Gespeichert wird die Zeichnung als Bild auf dem Weg der Notizfotos: eigene Zeile, drei Größen, Text daneben, Vollbild, offline, privater Ordner, Sicherung mit Fotos, höchstens 20 Bilder je Notiz.
  Beschreibung „Zeichnung“ statt „Foto“, dadurch zeigen auch ältere Fassungen der App sie an.
- „Weiterzeichnen“ in der Leiste am Bild: öffnet das Bild wieder als Blatt. Es entsteht eine neue Datei, die alte geht den üblichen Weg (nach 7 Tagen weg). Einzelne alte Striche lassen sich wegradieren,
  aber nicht verschieben (Frage 1).
- „Auf Foto zeichnen“ in derselben Leiste (Frage 2).

**Teil 2: Links**
- Knopf „Link“: Adresse und freiwilliger Text. Markierter Text wird übernommen, fehlendes `https://` ergänzt. Erlaubt sind nur `http` und `https`. Gespeichert wird übliches Markdown.
- Beim Schreiben sehen Links und Adressen wie Links aus (nur Anzeige). Ein Tipp zeigt „Öffnen“, „Ändern“, „Entfernen“.
- Beim Lesen: Steht ein Link allein in einer Zeile, wird er eine große Fläche mit Text und Name der Webseite, YouTube mit eigenem Zeichen (Frage 3). Mitten im Text bleibt er unterstrichen.
- Kein eingebettetes Video, kein Vorschaubild und kein automatisch geholter Titel: Sonst erführe der Anbieter schon beim Ansehen, wer die Notiz liest.

**Teil 3: Farben**
- Sechs Farben oder keine, wählbar beim Schreiben unter dem Text. Vorhandene Notizen haben keine Farbe. Gemeinsame Notizen: alle sehen dieselbe Farbe, Gäste ändern sie nicht.
- Sichtbar in der Übersicht (Frage 4), beim Lesen und in Kachel und Widget. Der Name der Farbe wird vorgelesen. Kontrast in Hell und Dunkel geprüft.
- Datenbank: Spalte `color` an `notes`, leer erlaubt, nur die sechs Namen gültig. Rechte und Regeln der Tabelle bleiben. Farbe geht in Sicherung, Import und die private Kopie mit. Haben zwei gleichzeitig nur die Farbe
  geändert, gilt die neuere, ohne „andere Fassung“. Beim Bauen prüfen: Geräte ohne Update und ältere lokale Zeilen dürfen eine Farbe nie leeren.

**Schon da:** Abhak-Listen (seit 5c), hier ist nichts zu tun.
**Bewusst weggelassen:** einzelne Striche verschieben, Formen und Lineal, Text im Zeichenblatt, Handschrift erkennen, Filter nach Farbe, Umgestaltung der Übersicht (Phase 2).

**Fragen (Empfehlung zuerst)**
1. Zeichnung als Bild, weiterzeichnen und radieren geht · oder jeder Strich einzeln gespeichert und verschiebbar (deutlich aufwendiger, ältere Geräte sähen die Zeichnung nicht).
2. Auf Fotos zeichnen: Das bemalte Bild kommt unter das Foto, das Original bleibt · oder es ersetzt das Foto · oder gar nicht.
3. Link allein in einer Zeile als große Fläche, auch in vorhandenen Notizen (nur Anzeige) · oder überall nur unterstrichen.
4. Farbe in der Übersicht: ganze Karte zart gefärbt (A) · oder Streifen am Rand (B).

**Ergänzungen des Nutzers (2026-12-30), umgesetzt:**
1. Langes Drücken auf eine Notiz in der Übersicht (am PC auch Rechtsklick): Menü mit Farbe ändern, Anheften/Lösen, Löschen (mit Rückgängig). Scrollen und Antippen bleiben, wie sie sind.
2. „Eigene Farbe“ mit dem Farbkreis des Browsers. Gespeichert wird genau die gewählte Farbe, gezeigt wird sie nur als zarter Ton; der Kontrast ist für alle Farben in Hell und Dunkel mindestens 4,5 : 1 (Test).
   Bis zu sechs zuletzt benutzte eigene Farben stehen bereit (je Gerät). Der Server nimmt nur die sechs Namen und `#rrggbb`.
3. „Aufnahme“ im Plus-Menü: Start, Pause, Stopp, Anhören, Einfügen; höchstens 5 Minuten, Sprachqualität. Baustein mit Abspielknopf, Stelle und Dauer, verschieben und entfernen wie ein Foto. Geladen wird erst beim
   ersten Abspielen, danach liegt die Aufnahme auf dem Gerät. WebM (Opus) zuerst, weil es sparsam ist (Wunsch 2026-12-30: rund 0,25 MB je Minute, auch in Chrome am PC; dort gemessen 0,24, auf Handy und iPad noch nicht),
   sonst MP4 (AAC, ältere Safari). Safari spielt WebM ab 17.4, ältere iPhones und iPads können Aufnahmen aus Chrome nicht abspielen. 1 GB reicht für rund 800 Aufnahmen von 5 Minuten. Der Datei-Speicher nimmt dafür zusätzlich `audio/mp4` und `audio/webm` an, bis 5 MB je Datei; Bilder hält eine Regel auf dem Server bei 2 MB.

**Kleine Entscheidungen beim Bauen:** Zeichnungen beginnen als „Mittel“ wie Fotos. Verschieben über „Nach oben“/„Nach unten“ in der Leiste am Bild. Beim Lesen steht die Farbe als Punkt mit Namen und als Linie, der Text bleibt
auf ruhigem Grund. Ein Titel, der aus einer Zeile mit Link entsteht, blendet diese Zeile beim Lesen nicht mehr aus. Grenze: Auf einem bemalten Foto nimmt der Radierer nach dem Speichern nur neue Striche weg, für einen
neuen Anfang bleibt das Original. Löscht jemand anders die Notiz genau in der halben Sekunde, bevor frisch Getipptes gespeichert ist, während schon ein Zeichenblatt offen ist, geht das Blatt verloren.
Ändern zwei Geräte gleichzeitig dieselbe Notiz und eines hat noch die alte App-Fassung, kann die Farbe verloren gehen.

**Tests:** Logik (Lesen und Schreiben von Links und Zeichnungen Zeichen für Zeichen, vorhandene Notizen unverändert, Fotowege privat/gemeinsam, gleichzeitige Änderungen mit Farbe, alte Zeilen ohne Farbe), Rechte-Test für die neue Spalte,
Browser (375, 820, 1280 px, auch Gast und offline) mit erfundenen Konten, Prüfagent voll. Stift am iPad und Zeichnen mit dem Finger testet der Nutzer.

### 6.11 Startseite: Größe per Ziehen, feste Plätze (Block E im Fahrplan; Plan bestätigt und umgesetzt 2026-12-31; Vorschau `docs/vorschau-startseite-ziehen.html`)
**Entschieden:** feste Plätze mit Lücken, PC ohne reines Symbol, größere Suche mit Knöpfen.

**Warum sich Widgets manchmal nicht verschieben lassen (nachgestellt):**
1. Gespeichert ist nur eine Reihenfolge, das Raster rückt danach alles selbst zusammen. In der Vorschau waren so 8 von 27 Stellen gar nicht erreichbar, mit festen Plätzen alle 159 geprüften.
2. Lücken, Ränder und der Platz unter der letzten Reihe nehmen beim Ziehen nichts an.
3. Zieht man mit der Maus sofort schnell los, bricht das Greifen ab (`useHoldDrag`, Zeitgeber mit 0 ms gegen `SCROLL_PX`).

**Größen** (Handy bekommt dieselben wie das iPad; am Handy gehen Breit und Groß über die ganze Breite)

| Bereich | Symbol | Mittel (2 × 2) | Breit (4 × 2) | Groß (4 × 4) |
|---|---|---|---|---|
| Kalender | Zahl | nächster Termin heute, darunter die nächsten 3 Tage mit Anzahl | heute, daneben die nächsten 3 Tage | ganzer Monat, darunter heute |
| Einkauf | Zahl | zuletzt benutzte Liste | zwei Listen | bis zu vier Listen |
| Aufgaben | Zahl | heute | dazu die nächsten 7 Tage | dazu ohne Termin und von anderen |
| Putzplan | – | wer dran ist, wie viel erledigt | dazu, was offen ist | dazu nächste Woche und danach |
| Vorrat | Punkt | läuft bald ab | dazu Nachkaufen | dazu Lagerorte mit Anzahl |
| Notizen | – | Titel der angehefteten | zwei Zettel | vier Zettel mit Anfang des Textes |
| Finanzen | Punkt | nur „Frei“ | dazu Abbuchungen | dazu Ausgaben je Kategorie |
| Rezepte | – | heute und morgen | die nächsten 4 Tage | die ganze Woche; ohne Plan die zuletzt angesehenen |

„Heute“: Zeile, Breit, Groß (mit morgen). Suche: Symbol, halbe Leiste, Leiste, Hoch (darunter „Neu“ mit vier Knöpfen, Gäste nicht). „Neu“: Symbol, Mittel, Breit. Der PC behält Klein, Breit, Groß ohne
reines Symbol, weil dort die Seitenleiste alle Symbole zeigt. Der Putzplan-Dienst steht seit Block C schon in „Heute“.

**Bedienung:** Antippen im Bearbeiten-Modus zeigt grüne Griffe (Rand und Ecke, auf der Seite mit Platz). Die Größe rastet beim Ziehen ein, der Inhalt wechselt sofort, die Nachbarn weichen aus. Beim Verschieben folgt
das Element selbst dem Finger, ein Rahmen zeigt den Platz. Ohne Ziehen: Größe und „Links, Hoch, Runter, Rechts“ im Feld unten. Jedes Widget bleibt eine Tippfläche, abgehakt wird dort nichts (Ausnahme: die Knöpfe von „Neu“).

**Feste Plätze:** Jedes Element bleibt, wo man es ablegt, Lücken bleiben. Was im Weg ist, weicht an die nächste freie Stelle aus, oder rückt samt allem darunter tiefer, wenn es zu breit ist, um daneben zu stehen; ganz leere Reihen verschwinden. Gespeichert je Spaltenzahl, hochkant und quer am iPad
also getrennt. Wer nichts ändert, sieht seine heutige Anordnung unverändert.

**Umsetzung:** keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt, keine Serverfunktion. Neue Felder in `profiles.settings.layout` für die Plätze; die Reihenfolge wird weiter mitgeschrieben, damit ältere App-Fassungen etwas Sinnvolles
zeigen. Platzrechnung als reine Funktion mit Tests, am PC und auf Handy/iPad dieselbe. Reine Optik und Bedienung, also eine Runde Prüfagent.

**Haken:** Großes zeigt mehr für andere, die mit draufschauen (Notiztext, Beträge), nur nach eigener Wahl. Mit mehreren großen Widgets muss man scrollen. Bei 3 und 5 pro Reihe passen zwei mittlere nicht nebeneinander.

### 6.12 Push-Benachrichtigungen (Block H im Fahrplan; Plan mit den Empfehlungen A bis D und neuem Überblick **bestätigt am 2027-01-01**; Schritt 1 umgesetzt am 2027-01-01, vom Nutzer getestet; Schritt 2 umgesetzt am 2027-01-01; Vorschau `docs/vorschau-push.html`)
**Grundsatz:** Es kommt nichts, bis man es auf einem Gerät selbst einschaltet. Ist nichts los, kommt auch keine Meldung.

**Was kommt an**

| Art | Wann | Was drinsteht |
|---|---|---|
| Täglicher Überblick | einmal am Tag, Uhrzeit einstellbar (vorbelegt 7:00) | Termine von heute, fällige Aufgaben (meine und nicht zugeteilte), Putzplan (mein Dienst, meine Putzaufgaben), Vorrat (was heute in die 3-Tage-Frist kommt oder heute abläuft), „Heute gibt es …“, Kündigungsfristen (30 und 7 Tage vorher, ohne Beträge) |
| Termin-Erinnerung | so lange vorher, wie im Termin gewählt | Titel, Uhrzeit, Ort |
| Haushalt | gesammelt nach etwa 5 Minuten | Aufgabe mir zugeteilt, Termin mit mir neu oder verlegt, jemand ist beigetreten. Nie für eigene Aktionen |

**Täglicher Überblick (Wunsch 2027-01-01):** Titel mit den zwei wichtigsten Zahlen („Dein Tag: 2 Termine · 3 Aufgaben“), darunter höchstens vier Zeilen, je Bereich eine, immer in der Reihenfolge 📅 Termine, ✅ Aufgaben, 🧹 Putzplan, 🍝 Essen,
⏳ Läuft ab, 📄 Kündigungsfrist. Je Zeile nur das Wichtigste, der Rest als „+2 weitere“. Ab dem fünften Bereich stehen Zeichen und Anzahl am Ende der vierten Zeile. Leere Bereiche fallen weg, ist nichts los, kommt nichts. Ein Tipp öffnet „Dein Tag“
(`/heute`) mit allem. Je Gerät „Kurz“ (nur der Titel, Vorgabe) oder „Ausführlich“; das ersetzt den Schalter „Inhalte auf dem Sperrbildschirm“.

**Einstellungen** (Einstellungen → Benachrichtigungen, eigenes Blatt)
- Je Gerät: ein oder aus, Inhalte „Kurz“ oder „Ausführlich“, „Testmeldung schicken“.
- Je Person, gilt auf allen eigenen Geräten: Uhrzeit des Überblicks (spätestens 22:00), Schalter je Art (Termine, Aufgaben, Putzplan, Vorrat, Essensplan, Finanzen, Haushalt), Ruhezeit (vorbelegt 22:00 bis 7:00), Haushalte einzeln abschaltbar.
- Ruhezeit: Haushalts-Meldungen warten bis zu ihrem Ende. Termin-Erinnerungen kommen trotzdem (Empfehlung C). Der Überblick richtet sich nur nach seiner Uhrzeit.
- Ein Tipp öffnet den Eintrag, beim Überblick „Dein Tag“. Liegt der Eintrag in einem anderen Haushalt, wechselt die App dorthin.

**Erinnerung am Termin:** neues Feld „Erinnerung“ (Keine, zum Beginn, 10 Minuten, 1 Stunde, 1 Tag vorher; bei ganztägigen am selben Tag um 8:00 oder am Vortag um 18:00). Sie bekommen die Beteiligten, ohne Beteiligte alle im
Haushalt, private nur die eigene Person. Vorhandene Termine bleiben unverändert und haben keine Erinnerung, bis man eine wählt.

**Privates und Rechte**
- Die Datenbank selbst sucht für jede Person nur heraus, was diese Person auch in der App sehen darf (Mitgliedschaft, „Nur für mich“, Gäste ohne Finanzen). Dafür kommen eigene Prüfungen in den Rechte-Test.
- Die Meldung ist vom Server bis zum Gerät verschlüsselt. Google, Apple und Mozilla stellen sie zu, können sie aber nicht lesen.
- Abmelden, „Andere Geräte abmelden“, Austritt und Konto löschen beenden die Meldungen: Der Server schickt nur, solange die Anmeldung dieses Geräts noch gilt.
- Verschickt wird nur an die bekannten Zustelldienste von Google, Apple, Mozilla und Microsoft, nie an eine andere Adresse.

**Umsetzung**
- **Zwei Migrationen statt einer** (geändert 2027-01-01, damit nichts Unbenutztes in der Datenbank liegt): `0028` Grundlage und Überblick (Erweiterungen `pg_cron` und `pg_net`, `push_settings` mit RLS, drei gesperrte Tabellen für Geräte, Merkzettel
  und Einmal-Karten); ändert nichts Vorhandenes, auch `delete_account` nicht. `0029` bringt später Erinnerungen, Haushalts-Meldungen und Ruhezeit (`reminder_minutes` an `calendar_events`, Warteschlange, Trigger, die das Speichern nie aufhalten).
- **Geheimer Push-Schlüssel:** Der Server erzeugt ihn selbst und legt ihn verschlüsselt in den Supabase-Tresor (Vault). Er steht in keiner Tabelle der App, in keiner Antwort und keinem Protokoll.
- **Ausweis des Zeitgebers:** kein festes Geheimnis, sondern je Aufruf eine Einmal-Karte. Die Datenbank merkt sich nur ihre Prüfsumme, sie gilt 2 Minuten und genau einmal.
- **Serverfunktion `homebase-push`:** Alle 5 Minuten prüft die Datenbank, ob etwas fällig ist, und ruft sie nur dann auf. Sie nutzt dieselben Rechenregeln wie die App (Wiederholungen, abgehakte Termine, Putzdienst), beim Bauen aus dem App-Code
  zusammengefasst, nicht nachgeschrieben. Niemand muss etwas eintragen oder kopieren.
- **App:** Zusatz im Service Worker (Meldung zeigen, Tipp öffnet den Eintrag), `shared/push`, Blatt in den Einstellungen, Feld im Termin. Keine Pakete, `LOCAL_DB_VERSION` bleibt 14. Verschlüsselung mit Bordmitteln, geprüft am amtlichen Beispiel
  aus RFC 8291.
- **Reihenfolge (so bestätigt am 2026-12-23):** H1 = Grundlage, Testmeldung, täglicher Überblick. Handytest. Danach H2 = Termin-Erinnerungen, Haushalts-Meldungen und Ruhezeit.
- Voller Prüfagent (Datenbank, Rechte, Serverfunktion). Probelauf und Rückweg wie immer vor dem Anwenden.

**Bestätigt:** A) Inhalte anfangs „Kurz“. B) Erinnerung steht am Termin und gilt für alle Beteiligten, statt je Person eine eigene. C) Termin-Erinnerungen kommen auch in der Ruhezeit.
D) Alle Arten sind nach dem Einschalten an, nur Finanzen aus.

**Grenzen:** Braucht Internet; was nur offline eingetragen ist, kennt der Server nicht. Meldungen können etwa 5 Minuten später kommen, bei Samsung durch den Akku-Sparmodus auch mehr. iPad und iPhone nur mit der App auf dem Home-Bildschirm und
ab iPadOS/iOS 16.4. Am PC nur, wenn der Browser läuft. Uhrzeiten gelten für Deutschland. Echte Meldungen kann nur der Nutzer auf seinen Geräten testen.

**Grenzen von Schritt 2:** Absagen und Löschen melden sich nicht. Werden bei „reihum“ Termin und Person zugleich von Hand geändert, kommt nichts. Eine wiederhergestellte Aufgabe kann noch einmal als „Neue Aufgabe“ erscheinen. Eine Erinnerung zwischen
2:00 und 2:30 in der Nacht zur Sommerzeit fällt aus. Die Erinnerung gilt für die ganze Serie, nicht für einzelne Tage.

**Bewusst weggelassen:** Meldungen zur Einkaufsliste, mehrere Erinnerungen je Termin, Überblick am Vorabend, Erinnerung zur Uhrzeit einer Aufgabe, Zahl am App-Symbol, Abhaken direkt in der Meldung.

### 6.13 „Was ist neu“ und Einführung (Block I im Fahrplan; Plan mit den Empfehlungen A bis C **bestätigt am 2027-01-01**, umgesetzt am 2027-01-01; Vorschau `docs/vorschau-neu-einfuehrung.html`)
**Grundsatz:** Beides drängt sich nie auf, erscheint je Konto nur einmal und steht danach in den Einstellungen.

**„Was ist neu“**
- Nach einem Update mit etwas Spürbarem steht oben auf der Startseite eine kleine Karte: „Neu in Homebase“ mit einem Satz, „Ansehen“ und „Ausblenden“. Nichts springt von selbst auf (Empfehlung A).
- „Ansehen“ öffnet ein Blatt mit höchstens drei Punkten: Symbol, kurzer Titel, ein Satz, dazu ein Knopf, der direkt dorthin führt. Wer etwas nicht nutzen kann (Gast, Bereich abgeschaltet), sieht den Punkt nicht; bleibt keiner übrig, kommt keine Karte.
- Kleine Korrekturen bekommen keinen Eintrag. Angesehen oder ausgeblendet gilt auf allen eigenen Geräten.
- Abschalten unten im Blatt: „Hinweis auf Neues zeigen“. Nachlesen geht immer unter Einstellungen → Über die App → „Was ist neu“, dort stehen die letzten fünf Ausgaben.
- Neue Konten sehen nur, was nach ihrem Beitritt dazukam. Wer auf einem Gerät noch eine alte Fassung hat, sieht die Karte erst nach dem Aktualisieren.

**Einführung für neue Mitglieder**
- Vier kurze Seiten beim ersten Öffnen, jederzeit mit „Überspringen“ zu beenden:
  1. **Installieren**, nur am Handy und iPad im Browser: Android mit Knopf, wenn der Browser ihn anbietet, sonst mit Anleitung; iPhone und iPad mit Anleitung. Zuerst, weil sich die installierte App auf Apple-Geräten neu anmeldet und Meldungen dort nur installiert gehen.
     Der Rest folgt in der installierten App, „Ohne Installieren weiter“ geht auch.
  2. **Willkommen:** wer was sieht. Der gemeinsame Haushalt für alle, „Nur für mich“ und der persönliche Haushalt nur für einen selbst.
  3. **Startseite:** antippen öffnet, lange drücken ordnet an, das Haus führt zurück.
  4. **Meldungen:** einschalten oder „Später“. Gefragt wird nur nach dem Tipp auf den Knopf. Geht es auf dem Gerät nicht, fällt die Seite weg.
- Angepasst: Gäste lesen, dass sie alles ansehen, aber nichts ändern können. Wer allein ist, liest statt des gemeinsamen Haushalts, wie man jemanden einlädt. Am PC ist von Maus und Seitenleiste die Rede.
- Die Einführung kommt erst nach dem Beitritt auf der Startseite, nie über einer angetippten Meldung oder einem geteilten Link. Solange sie offen ist, kommt kein anderer Hinweis.
- Bisherige Mitglieder bekommen sie nicht von selbst. Die erste Ausgabe von „Was ist neu“ verweist darauf (Empfehlung B). Wieder ansehen: Einstellungen → Über die App → „Einführung“.

**Erste Ausgabe:** Termin-Erinnerungen, Meldungen aufs Gerät, Einführung.

**Umsetzung:** zwei kleine Merker je Konto in `profiles.settings.layout` (zuletzt gesehene Ausgabe, Einführung erledigt) und der Schalter. Neu oder bisherig entscheidet `profiles.created_at`. Texte in `de.ts`, dadurch auch offline. Keine DB-Änderung, keine
Serverfunktion, keine Pakete, `LOCAL_DB_VERSION` bleibt 14. Öffnen ändert keine Haushaltsdaten.

**Bestätigt:** A) Karte auf der Startseite statt eines Blatts, das von selbst aufgeht. B) Bisherige Mitglieder nur mit Verweis, nicht von selbst. C) Die Server-Abfrage „Gibt es dieses Konto noch?“ (vorgemerkt 2026-12-22) kommt im zweiten
Sicherheits-Check mit, mit eigener SQL-Vorlage.

**Bewusst weggelassen:** Rundgang mit Pfeilen über der echten Oberfläche (geht bei jeder Umgestaltung kaputt, und Phase 2 steht an), Videos, Ansage per Push-Meldung, automatisch aus den Commits erzeugte Texte. Das Aussehen wird in Phase 2 mit angepasst.

### 6.14 Aufräumen verwaister Fotos und Aufnahmen (nach Block I; Plan vom 2027-01-01, **bestätigt am selben Tag, angewendet und eingeschaltet am 2027-01-01** mit 7 Dateien auf der Merkliste)
**Was liegen bleibt:** Dateien, auf die nichts mehr zeigt (die App räumt nach 7 Tagen selbst auf, aber nur, wenn sie auf demselben Gerät noch einmal geöffnet wird), Fotos gelöschter Haushalte und die privaten Notizfotos von Personen, die nicht mehr dabei sind.

**Wann gilt eine Datei als verwaist?** Eine der drei Lagen muss zutreffen, im Zweifel bleibt sie:
1. Den Haushalt gibt es nicht mehr.
2. Sie liegt im privaten Ordner einer Person, die diesem Haushalt nicht mehr angehört.
3. Kein Eintrag nennt sie. Geprüft werden Artikel, Kategorien, Lagerorte und Rezepte (auch gelöschte Einträge zählen als Verweis) und der Text aller nicht gelöschten Notizen.

**Ablauf:** Einmal in der Woche vermerkt der Server verwaiste Dateien mit Datum. Ist eine Datei zwischendurch wieder in Gebrauch, fällt der Vermerk weg. Erst wenn sie 90 Tage lang bei jedem wöchentlichen Blick verwaist war, wird sie gelöscht, direkt davor noch einmal geprüft,
höchstens 100 Dateien je Lauf. Die Frist schützt Geräte, die lange offline waren, und Personen, die man versehentlich entfernt hat und wieder einlädt.

**Umsetzung:** Migration `0030` (eine gesperrte Merkliste, Funktionen nur für den Server, ein Eintrag im Zeitplan) und Serverfunktion `homebase-clean-files`, die sich wie `homebase-push` mit einer Einmal-Karte ausweist. Löschen geht nur über die
Speicher-Schnittstelle, nie per SQL. Keine Änderung an vorhandenen Tabellen, Einträgen oder der App, keine Pakete. Rechte-Test je Lage, dazu „in Gebrauch wird nie vermerkt“. Probelauf, Rückweg und voller Prüfagent wie immer. Vor dem Einschalten zeigt Claude, wie viele
Dateien vermerkt würden.

**Entschieden:** A) Frist 90 Tage für alle drei Lagen. B) Die beim Einschalten schon verwaisten Dateien laufen mit, mit Frist ab dem Einschalten. Das ist eine ausdrückliche Ausnahme von „Vorhandenes bleibt unangetastet“, **nur für diese Dateien**.

**Bewusst weggelassen:** Papierkorb oder Knopf in der App, Aufräumen gelöschter Einträge in der Datenbank, Fotos gelöschter Artikel.

### 6.15 Zweiter kurzer Sicherheits-Check (abgeschlossen 2027-01-01: nichts Dringendes gefunden, Probelauf der Datenbank 1187/1187 wie erwartet und zurückgenommen, vier kleine Verbesserungen gebaut)
Gleiche Regeln und dieselben vier Wege wie in 6.3c: erst prüfen, nichts ändern, dann Bericht „sicher / verbessern / Risiko“, dann ein Plan für die Verbesserungen. Ausnutzbares steht nur im Chat, bis es behoben ist.

**Umfang:** nur, was seit dem ersten Check (2026-12-28) dazukam, dazu eine kurze Wiederholung der wichtigsten alten Prüfungen.
1. **Rezept-Import:** Lässt sich die Serverfunktion auf interne Adressen oder als Lastwerkzeug lenken (Umleitungen, Tricks mit Adressen, riesige Seiten)? Kommt Schadcode aus einer fremden Seite bis in die App? Dazu Teilen-Menü und Video-Links.
2. **Meldungen:** Kann jemand fremde Meldungen auslösen, mitlesen oder umleiten? Steht Privates nur bei der eigenen Person? Was sieht man auf dem Sperrbildschirm? Fremde Zustelladressen, gefälschte Meldungen im Service Worker, Gast und entfernte Mitglieder.
3. **Passwort vergessen:** Raten von Codes, Auskunft darüber, ob es ein Konto gibt, Zwei-Faktor umgehen, alte Sitzungen nach dem Wechsel.
4. **Sicherung mit Fotos:** manipulierte ZIP-Dateien (riesig, falsche Pfade, fremde Dateitypen, Schadcode im Inhalt).
5. **Notizen:** eingefügte Links, Zeichnungen und Aufnahmen, Mikrofon-Erlaubnis, Dateitypen und Größen am Server.
6. **Datenbank `0025` bis `0030`:** jede neue Tabelle und Funktion mit erfundenen Konten angreifen, auch Gast und Fremde. Aufräumen: Kann jemand erreichen, dass fremde, gebrauchte Dateien gelöscht werden?
7. **Kurz wiederholt:** Geheimnisse in der Git-Geschichte und der gebauten App, CSP, Rechte aller Tabellen, Funktionen und des Speichers, GitHub-Ablauf, bekannte Schwachstellen in Paketen (nur Abfrage, nichts installieren).

**Entfällt (Entscheidung des Nutzers 2027-01-01): „Gibt es dieses Konto noch?“** Den Knopf „Daten auf diesem Gerät löschen“ gibt es nach einer abgelaufenen Anmeldung schon. Anlass für den Plan: War die Anmeldung auf einem Gerät schon abgelaufen, als das Konto gelöscht wurde, bleiben dort Daten liegen. Eine kleine Abfrage ohne Anmeldung nimmt die lange, zufällige Kontonummer, die das Gerät noch kennt, und antwortet nur
mit „gelöscht“ oder nicht. Keine Adresse, kein Name, keine Liste. Bei jedem Fehler und ohne Netz gilt: nicht gelöscht. SQL, Probelauf und Rückweg vorher zeigen.

**Empfehlungen zur Entscheidung:** A) Umfang wie oben, also nicht noch einmal alles. B) (entfällt mit der Abfrage) Meldet der Server „gelöscht“, räumt die App nicht von selbst auf, sondern zeigt „Dieses Konto gibt es nicht mehr“ mit dem Knopf „Daten auf diesem Gerät löschen“.

## 7. Fahrplan ab Januar (Wunsch des Nutzers, 2026-12-28)

**Zuerst alle Funktionen, das Aussehen der ganzen App ganz zum Schluss in einem eigenen Schritt.** Bis dahin keine großen Umgestaltungen, nur das Nötige, damit
Neues gut bedienbar ist. Dieser Abschnitt gilt vor Abschnitt 4 und 6, wenn sie sich widersprechen. Punkte mit **„Idee:“** sind Vorschläge, die Claude im passenden Block zur
Entscheidung vorlegt. Je Block: erst Plan und Vorschau mit gesammelten Fragen, dann bauen. Anmerkungen von Claude stehen getrennt in 7.4.

### 7.1 Phase 1: Funktionen
A bis E, G bis I, der erste Teil von J und das Aufräumen verwaister Dateien sind live. **Reihenfolge für den Rest (bestätigt 2027-01-01):** I → Aufräumen verwaister Fotos und Aufnahmen → zweiter kurzer Sicherheits-Check (abgeschlossen) → Phase 2.

#### A) Finanzen (umgesetzt 2026-12-28; Plan in 6.3b)
**Geändert am 2026-12-28:** Seltene Zahlungen zählen nur in ihrem Abbuchungsmonat statt umgerechnet jeden Monat, dazu Monatswechsler und Reiter. Es gilt 6.3b.
- Fehler: „Nächste Abbuchung“ und „Gilt ab“ überlappen im Formular für einen neuen Eintrag.
- Einfache Rechnung: Alle regelmäßigen Einnahmen und Fixkosten zählen sofort als normaler Monat, egal wann sie abgebucht werden. Vierteljährliches, Jährliches usw. wird auf den
  Monat umgerechnet. Anlass: Es stand überall 0 €, weil alles ab Januar gilt, das verwirrt.
- Das Abbuchungsdatum ist nur eine Info im Eintrag und beeinflusst keine Rechnung. Im Kalender darf es weiter als Info stehen.
- Oben ein klarer Betrag „Frei verfügbar“ = Einnahmen minus Fixkosten (minus Budgets, wenn eingeschaltet).
- Unter den Einnahmen und unter den Fixkosten je eine Gesamtsumme, die sich beim Hinzufügen und Entfernen sofort aktualisiert.
- Direkt bei der Fixkosten-Summe ein Schalter „Budgets einrechnen“ (an/aus), im Bereich Finanzen selbst, nicht in den Einstellungen.
- „Gilt ab“ und „Nächste Abbuchung“ vereinfachen oder unter „Mehr“ verstecken, mit erklärtem Vorschlag.
- Vorhandene Einträge werden nicht verändert, nur Rechnung und Anzeige.
- Idee: Liste „Verträge“ mit allen „kündbar bis“-Fristen, sortiert nach Datum.

#### B) Sicherheits-Check (direkt nach den Finanzen)
Die App prüfen wie ein Angreifer, ausschließlich mit Testkonten, auf dem Testserver oder rein lesend. Echte Daten werden nie verändert. Mindestens:
- Schadcode (Script/HTML) in Namen, Haushaltsnamen, Notizen, Rezepten, Kategorien, auch über Tiptap und eingefügten Text
- Gefährliche Links (`javascript:`, `data:`) in Notizen und Rezept-Quellen
- Fremde IDs in der Adresse oder in Anfragen ändern, um fremde Daten zu lesen oder zu ändern
- /admin oder versteckte Seiten aufrufen
- Schlüssel im Browser: nur der öffentliche Schlüssel, nie service_role oder Secrets
- Jede Tabelle, jede Funktion und der Foto-Speicher mit RLS bzw. Rechten geschützt, auch neue
- Selbst zum Eigentümer werden, Rollen ändern, sich in fremde Haushalte einschleusen
- Einladungscodes sowie Anmelde- und Zwei-Faktor-Codes durch Raten knacken (Begrenzungen prüfen)
- .env oder Secrets in Git, auch in der ganzen Geschichte und in GitHub Actions
- Uploads, die kein Foto sind (umbenannte Dateien, SVG/HTML, zu große Dateien)
- Rate Limiting und Eingabeprüfung bei allen Serverfunktionen, später auch beim Webseiten-Import (keine internen Adressen)
- Supabase-Einstellungen: Registrierung aus, erlaubte Weiterleitungsadressen, Passwortlänge, Sitzungen
- GitHub-Einstellungen: wer darf ändern, Schutz der Veröffentlichung, Hinweise auf unsichere Pakete (nur lesend prüfen, nichts installieren)
- Einbetten der App in fremde Seiten (Clickjacking) und was bei GitHub Pages dagegen möglich ist
- Was Claude sonst noch einfällt. Die App hat keine KI-Funktion; Claude sagt, ob trotzdem etwas zu beachten ist.

Ergebnis: eine verständliche Liste „sicher / verbessern / Risiko“, dann ein Plan für die Verbesserungen. SQL und Serverfunktionen wie immer vorher zeigen.

#### C) Aufgaben und Putzplan
- Aufgaben so simpel wie möglich, mit den Ansichten „Heute“, „Alle“ und „Erledigt“.
- Der Putzplan wird ein eigener Bereich mit eigenem Symbol, zur Startseite hinzufügbar und entfernbar.
- Idee: Putzplan reihum zwischen Mitgliedern (wer ist diese Woche dran), anzeigen in „Heute“.

#### D) Notizen (Plan und Umsetzung in 6.10)
- Zeichnen in Notizen, gut kombinierbar mit Text und Bildern. Ist dafür ein neues Paket nötig, vorher fragen.
- Links zu Webseiten und YouTube einfügen, gut erkennbar und antippbar.
- Jede Notiz bekommt eine Farbe, die in der Übersicht sichtbar ist.
- Idee: Checklisten in Notizen (abhakbare Punkte im Text).

#### E) Startseite (alle Geräte; Plan in 6.11)
- Alle Symbole und Widgets, auch die Suchleiste (in Breite und Länge), lassen sich durch Ziehen am Rand größer und kleiner machen, auch am Handy und iPad, in festen Stufen im Raster.
- Die Art wechselt mit der Größe: klein = nur Symbol, größer = Widget mit Inhalt, groß = ausführliche Ansicht. Jede Größe hat einen eigenen Zweck und zeigt wichtige Infos schnell und
  übersichtlich. Beispiel Kalender: Symbol, mittel = heute und die nächsten 3 Tage, groß = ganzer Monat. Claude schlägt das für jeden Bereich vor.
- Verschieben flüssiger und zuverlässiger. Manchmal lassen sich Widgets nicht an die gewünschte Stelle schieben.
- Idee: „Heute“ zeigt auch den Putzplan-Dienst.

#### F) Einkauf und Vorrat
- Es wird NICHT automatisch etwas vom Einkauf in den Vorrat übernommen. Der Vorrat bleibt als Reserve-Funktion, der Nutzer nutzt ihn wahrscheinlich kaum.
- **Entfällt (Wunsch 2027-01-01):** Wischgesten, „Geöffnet am“ und Inventur-Modus. Der Nutzer nutzt den Vorrat kaum.

#### G) Rezepte (früher „Block B“; Plan in 6.4a, an diese Punkte angepasst)
- Webseiten-Import (schema.org) und Teilen-Menü am Android.
- Kein YouTube-Auslesen und keine YouTube-API. Stattdessen bei einem Rezept nur ein Video-Link mit Knopf „Video ansehen“. Wird ein YouTube-Link geteilt oder eingefügt, entsteht ein
  neues Rezept mit diesem Link als Video.
- Wochenplan, „Heute gibt es …“ (in der Pinnwand „Heute“), Gerichte im Kalender, Einkauf für die Woche.
- Kochmodus, Vorrat abziehen, „Was kann ich kochen?“.
- Vorrat erst nach dem Einkauf reservieren, keine Fotos von Webseiten.
- Später: Küchenwecker, Ziehen im Wochenplan, Wochenvorlagen.

#### H) Push-Benachrichtigungen (früher „Block C“; Ziele in 6.5, Plan in 6.12)
- Je Art abschaltbar, täglicher Überblick, Ruhezeiten, Privates nur bei der eigenen Person.
- Idee: Erinnerung an Kündigungsfristen.

#### I) Für alle Mitglieder (bestätigt 2027-01-01; Plan in 6.13)
- „Was ist neu“ nach Updates, kurz und abschaltbar.
- Kurze Einführung für neue Mitglieder beim ersten Öffnen.

#### J) Daten (vorgemerkt)
- „Passwort vergessen“ mit eigenem Postfach und Sicherung mit Fotos: Plan in 6.3d.
- Aufräumen verwaister Fotos und Aufnahmen: **bestätigt** (2027-01-01), kommt direkt nach Block I mit eigenem Plan.
- **Entfällt (Wunsch 2027-01-01):** .ics-Import.

### 7.2 Phase 2: Aussehen (ganz zum Schluss)
- Ganze App in UI und UX durchsehen: simpel, sofort verständlich, alles hat seinen Platz, greift organisch und logisch ineinander.
- Was gut funktioniert, nicht ohne Grund ändern. Verbesserungen, die auffallen, angehen.
- Kalender: Aufbau und Bedienung bleiben 1:1, sein Aussehen wird an das neue Design angepasst, damit er nicht als einziger Bereich anders aussieht.
- Haus-Symbol und Zurück-Pfeil: beste, gut erreichbare Position je Gerät, harmonisch abgestimmt.
- iPad: seitlich wirkende Ausrichtung der Symbole prüfen.
- Klar trennen, was für iPad, Handy, PC oder alle gilt, damit nichts unnötig geändert wird.
- Idee: Eine feste Farbe pro Bereich, einheitlich in Symbol, Widget und Kopfzeile.
- Idee: Einheitliche leere Zustände mit kurzem Hinweis, was man hier tun kann.
- Idee: Große Schrift und Dunkelmodus überall sauber prüfen.
- Das Widget „Putzplan“ gefällt dem Nutzer noch nicht (Rückmeldung 2026-12-30): beim Design gemeinsam ansehen.
- Notizen: Fotos, Zeichnungen und Aufnahmen per Ziehen verschieben statt nur mit „Nach oben“ und „Nach unten“ (Wunsch 2026-12-30).
- Regel „Luft zum Atmen“ aus DESIGN.md gilt überall.

### 7.3 Regeln (unverändert)
Echte Daten nicht anfassen, keine Pakete ohne Frage, SQL vorher zeigen mit Probelauf und Rollback, Serverfunktionen vor dem Veröffentlichen zeigen, Hochladen nur nach Freigabe.
Prüfagent voll bei Datenbank, Rechten, Rechenregeln, Sicherheit und Serverfunktionen, bei reiner Optik reicht eine Runde.

### 7.4 Anmerkungen von Claude (2026-12-28; für den Rest gilt die Reihenfolge in 7.1)
**Vorschlag zur Reihenfolge nach A und B:** J, erster Teil („Passwort vergessen“, Sicherung mit Fotos) → C → D → G → E → H → I → Rest von J und F → kurzer zweiter Sicherheits-Check → Phase 2.
- J zum Teil vorgezogen: Inzwischen stecken echte Daten von mehreren Personen in der App, und der Export enthält keine Fotos.
- C, D und G vor E: Dann gibt es alle Bereiche und Inhalte (Putzplan, Notizfarben, „Heute gibt es …“) schon, wenn die Größen der Startseite entworfen werden.
- H nach C und G: Der tägliche Überblick braucht Putzplan-Dienst und Essen. I danach, weil die Einführung sonst sofort veraltet.
- Zweiter Sicherheits-Check: G, H und J bringen neue Serverfunktionen, die der erste noch nicht kennt.

**Das gibt es schon:**
- Checklisten in Notizen (Abhak-Listen, seit 5c).
- Putzplan reihum (seit 5b, je Putzaufgabe einstellbar). Die Zeile „Aufgaben“ in „Heute“ zählt fällige Putzaufgaben schon mit. Es fehlt, dass dort steht, wer dran ist, und ein
  gemeinsamer Wochendienst.
- Vom Einkauf kommt nichts automatisch in den Vorrat. Es gibt nur ein Angebot beim Abschließen eines Einkaufs. In F entscheiden: behalten oder abschaltbar machen.
- Internetadressen in Notizen sind beim Lesen schon antippbar. Es fehlt das bequeme Einfügen mit eigenem Text und das deutliche Aussehen beim Schreiben.

**Fehlte in der Liste:**
- B: Test 2 mit Zwei-Faktor und Testkonto (offen seit 2026-12-25). Die Server-Abfrage „Gibt es dieses Konto noch?“ entfällt (6.15).
- H: Termin-Erinnerungen mit Vorlauf, Haushalts-Ereignisse und der Schalter für Inhalte auf dem Sperrbildschirm (6.5).
- C: „Demnächst“ fällt als Ansicht weg. Künftige Aufgaben stehen dann in „Alle“.
- Phase 2: Tempo mit vielen Daten prüfen, vor allem auf dem Samsung-Handy.

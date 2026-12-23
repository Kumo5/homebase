# Vision, Module und Roadmap

**HOMEBASE** ist die digitale Zentrale für den privaten Haushalt: Einkauf, Vorräte, Essen, Aufgaben,
Termine, Finanzen, Verträge, Dokumente und Notizen an einem Ort. Die App ist offline nutzbar, auf allen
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
| 7 | Finanzen und Budget | `finance` | C | 9 | über „Alle“ | lesen, Warteschlange |
| 8 | Verträge und Rechnungen | `contracts` | C | 9 | über „Alle“ | lesen, Warteschlange |
| 9 | Dokumente | `documents` | C | 10 | über „Alle“ | Metadaten, Dateien bei Bedarf |
| 10 | Haushalt und Mitglieder | `household` | B (Datenmodell A) | 1 (Datenmodell), 7 (Einladungen) | über „Alle“ | lesen |
| 11 | Notizen und Wissen | `notes` | B | 5 | über „Alle“ | voll |
| 12 | Einstellungen und Integrationen | `settings` | A / E | 1 (Grundlagen), 11 (Integrationen) | Zahnrad auf Start | voll |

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
   Kategorien, Geschäfte)              (shared/lib/recurrence)     (shared/files)
     │        │         │                │         │                 │
     ▼        ▼         ▼                ▼         ▼                 ▼
  Einkauf ◄─ Vorrat   Rezepte ──►    Aufgaben   Kalender ◄──── Dokumente
     ▲         ▲         │  (Zutaten → Einkauf,      ▲   ▲           │
     │         └─────────┘   abzüglich Vorrat)       │   │           │
     │                                               │   └── Verträge/Rechnungen (Fristen)
     └─────────────── Finanzen (Einkäufe fließen ein) ◄──── Verträge/Rechnungen (Kosten)

  Dashboard, globale Suche, Benachrichtigungsübersicht: lesen bei allen Modulen über deren api.ts mit
  (Manifest-Felder `dashboard`, `search`, `notifications`), ohne feste Abhängigkeit.
```

Pfeil „A ◄─ B“ heißt: B benutzt A (über `api.ts`).
- **Vorrat** → Einkauf: Mindestbestand unterschritten → Eintrag auf die Einkaufsliste.
- **Rezepte** → Vorrat + Einkauf: Zutaten abzüglich Vorrat auf die Einkaufsliste.
- **Finanzen** ← Einkauf: Laut Auftrag fließen Einkäufe automatisch ein. Offene Frage für Phase 9: Die
  Einkaufsliste kennt keine Preise. Vorschlag: Beim Abschließen eines Einkaufs fragt die App kurz nach dem
  Gesamtbetrag und legt daraus automatisch eine Ausgabe an.
- **Kalender** ← Aufgaben, Verträge/Rechnungen, Vorrat: zeigt deren Fälligkeiten an (keine Kopien).
- **Dokumente** ↔ Verträge/Rechnungen: Verknüpfung über `linked_table`/`linked_id`.

## 3. Gemeinsame Funktionen

| Funktion | Ab Phase | Umsetzung |
|---|---|---|
| Globale Suche | 4 oder 5 (sobald es mehr als ein Modul gibt; entschieden 2026-12-13), wächst | lokal in Dexie, einfache Textsuche; Module liefern Suchanbieter. Im Einkauf sucht das Eingabefeld selbst |
| Benachrichtigungsübersicht | 6 | Liste in der App (fällige Aufgaben, Fristen, ablaufende Vorräte) |
| Export / Backup | 3c (nur JSON-Export), Import und CSV je Modul später | JSON-Export aller Daten des aktiven Haushalts; Import erst später (kann Daten überschreiben, Supabase ist ohnehin die Sicherung) |
| Konto löschen | 7 (bevor weitere Mitglieder dazukommen) | doppelte Bestätigung, Edge Function |
| Push-Nachrichten | 11 | Integration, optional |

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
| 6 | Kalender, Benachrichtigungsübersicht | |
| **7** ✅ | Haushaltsmitglieder: 7a mehrere Haushalte + Wechseln · 7b/7c Einladungen, Rollen · 7d Realtime · 7e Konto löschen (vor Phase 5 gebaut) | gemeinsamer Familienhaushalt + eigener Bereich je Person (Abschnitt 1a); abgeschlossen 2026-12-22 |
| 8 | Rezepte und Essensplan | |
| 9 | Finanzen, Verträge und Rechnungen | |
| 10 | Dokumente (Storage) | |
| 11 | Integrationen (einzeln nach Absprache) | |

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

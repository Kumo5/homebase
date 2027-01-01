# Homebase – Haushaltsmanagement-PWA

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
- **Phase 3b (Bedienung & Ordnung): abgeschlossen** (2026-12-14, hochgeladen; Handy-Checkliste beim Nutzer offen).
  Migration `0005_einkauf_reihenfolge` angewendet (Probelauf 48/48 grün, Advisors unverändert). Pakete `@dnd-kit/core`,
  `@dnd-kit/sortable`, `@dnd-kit/utilities` installiert. Enthalten: Listen-Übersicht als Blatt + mehrere Listen löschen,
  Einträge auswählen/entfernen, Kategorien-Verwaltung (`?ansicht=kategorien`, 51 Symbole, „Sonstiges“ fest),
  Umbenennen als Umzug (offline-sicher, Ketten, über Kreuz → `docs/SYNC.md` 4c, `DATENBANK.md` §5), Großschreibung
  beim Anlegen (Artikel und Kategorien), Reihenfolge per Drag & Drop (eine für den Haushalt). 125 Tests.
  Testdaten am 2026-12-14 auf Wunsch per SQL aufgeräumt (nur `deleted_at`, wiederherstellbar): 1 Liste „Einkauf“, 12 Kategorien.
  Bekannte Grenze (akzeptiert): Kategorie/Favorit, die ein Offline-Gerät am alten Artikel während eines Umzugs ändert, gehen verloren.
- **Phase 3c (Geschäfte, Prioritäten, Artikel, Startseite, Export): abgeschlossen und hochgeladen** (2026-12-15).
  Migration `0006_einkauf_prioritaeten` angewendet (Rechte-Test jetzt 59/59 grün, Advisors unverändert), `LOCAL_DB_VERSION` = 3.
  Enthalten: Verwaltung über `?ansicht=kategorien|geschaefte|prioritaeten|artikel` (`shopping/pages/ManageView.tsx`,
  gemeinsame Sortierliste `SortableManager`), Geschäft je Eintrag (Artikel merkt es sich), Filter-Chips
  (`data/filter.ts`, je Gerät in localStorage; Geschäft in Liste + Einkaufsmodus, Priorität nur im Einkaufsmodus),
  Prioritäten (`data/priorities.ts`, „!Milch“ = dringend, Auswahl → Priorität), Artikel vergessen/bearbeiten
  (`shared/catalog/manage.ts`, `data/items.ts`), Startseiten-Kachel über Manifest `dashboardTile`, JSON-Export
  (`shared/db/exportData.ts`), Sortiermodus in der Adresse (`modus=sortieren`), Warnung bei doppelten Namen,
  Prioritätsfarben `--prio-*` (Kontrast geprüft, `DESIGN.md`). 146 Tests.
  Geschäftsnamen ohne automatische Großschreibung (Wunsch 2026-12-15, z. B. „dm“).
  **Jetzt: 1–2 Wochen Praxistest**, Handy-Checkliste beim Nutzer.
- Praxistest 3c vom Nutzer abgeschlossen (2026-12-15).
- **Phase 3d (Bilder): abgeschlossen und hochgeladen** (2026-12-15, Handy-Checkliste vom Nutzer bestätigt).
  Migration `0007_bilder` angewendet (Bucket `homebase-files` privat, 2 MB, WebP/JPEG/PNG; Spalten `image_path` an
  `items`/`categories`; Rechte-Test jetzt **73/73 grün**; Advisors: nur Leaked Password, 14× Unused Index).
  `LOCAL_DB_VERSION` = 4 (`_files`, `_file_deletes`). Code in `src/shared/files/`, Ablauf in `docs/SYNC.md` 7a.
  Artikelfotos (Artikel verwalten + Eintrag bearbeiten), Vorschaubild 40 px nur mit Foto, Antippen vergrößert,
  Kategorie-Bild statt Symbol, offline sofort sichtbar und später hochgeladen. Alte Bilder werden erst nach 7 Tagen
  gelöscht, nach dem Datenabgleich und nur, wenn weder lokal noch auf dem Server eine Zeile darauf zeigt.
  Akzeptierte Grenzen: HEIC in Firefox, Export ohne Bilder, seltene Dateileichen. 165 Tests.
  Vorschaubild ist überall ein eigener Knopf (`ImageZoomButton`): Vergrößern hakt nie ab.
- **Einkauf-Kachel Variante B: abgeschlossen und hochgeladen** (2026-12-15, Handy-Checkliste vom Nutzer bestätigt). Listen direkt in der Kachel (max. 5,
  `shopping/data/tile.ts`), roter Punkt bei dringenden Einträgen, keine Zahlen, „Alle Listen“ (nur bei mehr als 5) und
  „Neue Liste“ über die einmaligen Adressen `?listen=alle` / `?neu=liste`. Regel für alle Kacheln in `DESIGN.md`.
- **✅ Phase 3 (Einkauf) abgeschlossen** (2026-12-16): Nutzer hat 3d und Kachel auf dem Handy bestätigt und den Einkauf
  „erst mal fertig“ erklärt. Datei-Speicher am 2026-12-16 auf Wunsch per SQL geleert (6 Test-/Restdateien, Bucket leer).
- **Phase 4 (Vorrat): Plan bestätigt** (2026-12-16), aufgeteilt in **4a** (Lagerorte, Posten, Ablaufdatum, Kachel) und
  **4b** (Mindestbestand → Einkaufsliste, Einbuchen nach dem Einkauf). Entscheidungen des Nutzers: Posten statt
  Gesamtzahl; Lagerort-Vorlagen Kühlschrank, Gefrierschrank, Vorratsschrank, Keller; „bald ablaufend“ = 3 Tage;
  Ziel-Liste je Artikel (vorbelegt: erste Liste); Einbuchen nur als Angebot beim Abschließen. **Wunsch:** g↔kg und
  ml↔l werden umgerechnet (z. B. 500 g zählen gegen Mindestbestand 1 kg); andere Einheiten nicht. Vorrat ist gemeinsam
  (keine `visibility`).
- **Phase 4a (Vorrat: Lagerorte, Posten, Ablaufdatum, Kachel): abgeschlossen** (2026-12-16 hochgeladen, Handy-Checkliste 2026-12-17 ok).
  Migration `0008_vorrat` angewendet (Probelauf 85/85 grün; Advisors: nur Leaked Password, 20× Unused Index),
  `LOCAL_DB_VERSION` = 5. Modul `src/modules/pantry/` (unter „Mehr“, `/vorrat`), Adressen `?ort=<id>|ohne`,
  `?filter=bald`, `?ansicht=lagerorte`, einmalig `?posten=<id>` (Kachel). Eingabezeile und Sortierliste liegen jetzt
  gemeinsam in `shared/catalog/AddItemBar.tsx` und `shared/ui/sortable-manager.tsx` (Texte/Farbe als Props).
  „Stück“ wird überall als „ohne Einheit“ (null) gespeichert. 178 Tests. Browser-Test (360 px) und Prüfagent ok,
  hochgeladen am 2026-12-16.
  **Wunsch für 4b (2026-12-16):** Im Bearbeiten-Blatt des Vorrats auch die Kategorie des Artikels setzen können
  (neue Artikel aus dem Vorrat sind im Einkauf dann gleich richtig einsortiert).
- **Phase 4b (Mindestbestand, Nachkaufen, Einbuchen): abgeschlossen** (2026-12-17 hochgeladen, Handy-Checkliste 2026-12-19 ok), Empfehlungen A–D übernommen:
  A) auf die Liste nur beim Unterschreiten durch eigene Aktion (nicht durch Sync), B) ohne Menge, C) Posten ohne Menge
  = 1 Stück (zählt nicht bei g/kg/ml/l; neuer Mindestbestand übernimmt die Einheit der Posten), D) Einbuchen
  vorausgewählt nur für Artikel, die schon im Vorrat waren oder einen Mindestbestand haben. Doppelter Eintrag bei zwei
  Offline-Geräten ist akzeptiert. Dazu: Kategorie im Bearbeiten-Blatt, Knopf „Nachkaufen“ je Posten mit Listenauswahl
  (vorbelegt: Ziel-Liste des Mindestbestands, sonst zuletzt benutzte Liste). Migration `0009_vorrat_mindestbestand`
  angewendet (Probelauf 97/97 grün; Advisors: nur Leaked Password, 21× Unused Index), `LOCAL_DB_VERSION` = 6.
  Neu: `shopping/api.ts` (Listen, `putOnList`, `effectiveList`, `lastUsedListId`) und `pantry/api.ts` (`RestockSheet`),
  `pantry/data/minimums.ts` (Umrechnung, Unterschreiten → Liste, Umzug beim Umbenennen), Filter `?filter=nachkaufen`.
  **Wunsch 2026-12-17:** Gelöschte Ziel-Liste → erste Liste, das Blatt zeigt es an. Alle Listen gelöscht → neue erste Liste.
  196 Tests. Browser-Test (360 px) und Prüfagent ok (Hinweise eingearbeitet).
- **Phase 4c: umgesetzt und hochgeladen** (2026-12-19, Handy-Checkliste beim Nutzer offen): alles aus dem Plan unten; „Abziehen“ rechnet im
  Bearbeiten-Blatt nur das Mengenfeld um (gespeichert mit „Speichern“, 0 = aufgebraucht); Umbenennen läuft vor allen
  anderen Änderungen, damit Kategorie/Mindestbestand/Foto am gültigen Artikel landen. 206 Tests, Browser-Test (360 px
  und PC) und Prüfagent ok. Testdaten über die App entfernt.
- **Wünsche für 4d (2026-12-19):** (1) Mehrzahl bei Einheiten im Einkauf und Vorrat („2 Dosen“, „3 Packungen“,
  „2 Flaschen“ …). (2) Alle älteren Testartikel, die mit „Test“ anfangen (Testreis, Testjoghurt, „Testmehl mit einem
  sehr langen Namen …“ usw.), über die App vergessen.
  (3) Vorrat-Kachel wie die Einkauf-Kachel: Lagerorte direkt in der Kachel (max. 5, danach „Alle Lagerorte“),
  Tipp öffnet den Lagerort, oranger Punkt bei bald Ablaufendem, Tipp auf „Vorrat“ öffnet die Lagerort-Übersicht.
  (4) Bearbeiten-Blatt im Vorrat wie im Einkauf aufbauen (gleiche Bausteine/Reihenfolge, Name oben, danach
  vorratsspezifische Felder). Reihenfolge vom Nutzer bestätigt: Name, Foto, Menge|Einheit, Notiz, Kategorie, dann
  „Im Vorrat“: Lagerort, Haltbar bis (+ „Hält ca. … Tage“), Eingefroren am/Im Vorrat seit, Davon verbraucht,
  Mindestbestand; unten Aufgebraucht, Weggeworfen | Speichern. Kachel: Liste bald ablaufender Posten fällt weg.
  (5) „Davon verbraucht“ je nach Einheit (Gruppen im 4d-Plan).
- **Korrektur 4c nach Handytest (2026-12-19):** „Abziehen“ speichert jetzt sofort (mit allen anderen Änderungen im
  Blatt) und zeigt „… abgezogen, noch …“ mit Rückgängig. Vorher wurde nur das Mengenfeld umgerechnet und das Feld
  geleert; ein zweiter Tipp zeigte dann „Bitte eine Zahl …“. Leerzeichen in Zahlen werden ignoriert.
- **Phase 4d: umgesetzt und hochgeladen** (2026-12-19, Handy-Checkliste 2026-12-20 ok bis auf Nachkaufen → Korrektur; Grenzen akzeptiert: Rückgängig nach Verbrauch/„noch übrig“ nur für Menge+Status, Posten ohne Menge ohne −/Bruchteile). Korrektur 4c (`4855b80`) hochgeladen. Migration
  `0010_vorrat_extras` angewendet (Probelauf **106/106** grün; Advisors: nur Leaked Password, 19× Unused Index),
  `LOCAL_DB_VERSION` bleibt 6. Enthalten: Mehrzahl bei Einheiten (Einkauf + Vorrat), Bearbeiten-Blatt in der
  bestätigten Reihenfolge mit gemeinsamen Bausteinen (`shared/catalog/ItemFields.tsx`), Verbrauch in zwei Gruppen
  (Wiegen/Messen: „Davon verbraucht“; Zählen: −/+ und „noch übrig ¾ · ½ · ¼“), Weggeworfen + „Oft weggeworfen“
  (`?ansicht=weggeworfen`), Gesamtbild je Lagerort, Haltbarkeit je Artikel, „Im Vorrat seit“/„Eingefroren am“,
  Vorrat-Kachel mit Lagerorten. Testartikel „Test…“ über die App vergessen. 221 Tests, Browser-Test (360 px + PC).
- **Korrektur 4d nach Handytest (2026-12-20, hochgeladen, Handy-Checkliste beim Nutzer offen; Fälle ohne Auslöser vom Nutzer bestätigt):** Nachkaufen prüft nach jeder eigenen
  Änderung (Posten anlegen auch über die Eingabezeile, Menge, Verbrauch, Mindestbestand setzen/ändern), wenn sich dadurch
  etwas am Unterschreiten ändert (neu darunter, andere fehlende Menge, anderer Mindestbestand); nur Notiz o. Ä. löst nichts aus.
  **Ersetzt Entscheidung B:** fehlende Menge für alle Einheiten (unter 1 kg/1 l in g/ml, zählbare aufgerundet), wächst
  auf der Liste mit (500 g → 1 kg, g↔kg verglichen über `compareAmounts` in `shared/catalog/units.ts`), nie verringern.
  Ursache des Fehlers: Lag der Artikel vor der Aktion schon darunter (z. B. Mindestbestand in Packung, Posten in kg),
  passierte nichts. Bewusst ohne Prüfung: Einbuchen nach dem Einkauf, nur Ziel-Liste ändern. Mindestbestand übernimmt
  beim Einschalten die Einheit des Postens, Hinweis bei unpassenden Einheiten. Verbrauch steht direkt unter Menge |
  Einheit. Einkauf-Kachel: Überschrift öffnet „Alle Listen“. 229 Tests, Browser-Test (360 px), Prüfagent ok.
- **✅ Phase 4 (Vorrat) abgeschlossen** (2026-12-20): Nutzer hat die Korrektur auf dem Handy bestätigt und den Vorrat
  „erst mal fertig“ erklärt. Stand: Migrationen bis `0010`, Rechte-Test 106/106, `LOCAL_DB_VERSION` 6, 229 Tests.
- **✅ Phase 5 (Aufgaben, Putzplan, Notizen) abgeschlossen** (2026-12-22): Nutzer hat sie „vom Grundgerüst her fertig“ erklärt,
  5a, 5b, Umbau und 5c sind hochgeladen. Stand: Migrationen bis `0018`, Rechte-Test 263/263, `LOCAL_DB_VERSION` 10, 392 Tests.
  **▶ HIER WEITERMACHEN (Stand nach 6b, Schritt 2):**
  Gesammelte Handy-Checkliste (6a Kalender, Kamera-Knopf in Notizen, fünf Ansichten): vom Nutzer grob getestet, passt soweit. Fällt ihm später etwas
  auf, meldet er sich.
  **6b, Schritt 2 (Aufgaben/Putzplan, Personenfilter, Feiertage im Kalender): umgesetzt und hochgeladen** (2026-12-24, `c85c250`;
  Handy-Checkliste beim Nutzer offen). Keine DB-Änderung, keine Pakete, 620 Tests, Browser-Test (360, 820, 1280 px, auch Gast und offline) mit erfundenen Konten,
  Prüfagent (Befunde behoben). Neu: `tasks/api.ts`, `tasks/data/calendar.ts`, `calendar/data/filter.ts`, `shared/lib/holidays.ts`, Einstellungen →
  Haushalte → Feiertage (nur Eigentümer). Verhalten in ARCHITEKTUR.md „Aufgaben, Personen und Feiertage im Kalender“.
  **Zoom: umgesetzt und hochgeladen** (2026-12-24, Handy-Checkliste beim Nutzer offen). Alle Fotos in einer Vollbildansicht mit eigenem Zoom
  (`shared/files/ImageViewer.tsx`, `zoom.ts`), danach App-Zoom abgeschaltet; Regel und Grenzen in DESIGN.md „Zoom“. 624 Tests, Browser-Test
  (360, 820, 1280 px), Prüfagent. Echte Fingergesten und Safari testet der Nutzer.
  **Fotogröße in Notizen: umgesetzt und hochgeladen** (2026-12-24, Handy-Checkliste beim Nutzer offen). Beim Schreiben Foto antippen: Klein, Mittel, Groß, Volle Breite,
  Automatisch, Vollbild; PC/iPad dazu Griff an der Ecke. Zusatz im Notiztext (`![Foto, 50 Prozent](…)`), vorhandene Notizen unverändert; Verhalten in
  ARCHITEKTUR.md „Fotogröße“. Keine DB-Änderung, keine Pakete, 626 Tests, Browser-Test (360, 744, 820, 1280 px) mit erfundenen Konten, Prüfagent.
  **Kalender-Bedienung, Schritt 1 (Wischen, Monat in vier Stufen, Zeitleiste strecken, zu einem Datum springen): umgesetzt und hochgeladen**
  (2026-12-24, Checkliste Handy und iPad beim Nutzer offen; Schritt 2 erst nach seiner Rückmeldung). Verhalten in ARCHITEKTUR.md „Gesten im Kalender“. Keine DB-Änderung, keine Pakete, 634 Tests, Browser-Test
  (360, 820, 1280 px) mit erfundenen Konten und nachgestellten Berührungen, Prüfagent. Echte Fingergesten testet der Nutzer.
  Handytest von Schritt 1 (2026-12-24): funktioniert grundsätzlich, Bedienung soll aber näher an den Samsung-Kalender.
  **Kalender im Samsung-Stil, Teil 1 (Aufbau, Griff, Menü, Woche, Zeitleiste, Animationen im Kalender): umgesetzt und hochgeladen** (2026-12-24, `59058e4`,
  Checkliste Handy und iPad beim Nutzer offen). Keine DB-Änderung, keine Pakete, 633 Tests, Browser-Test (360, 820, 1280 px, quer) mit erfundenen Konten und nachgestellten Berührungen, Prüfagent.
  Verhalten in ARCHITEKTUR.md „Aufbau im Samsung-Stil“. Wünsche: Woche auch auf iPad/PC als Leiste mit dem Tag darunter; oben so wenig wie möglich, Seltenes ins Menü.
  **Notizfotos vereinfacht (Klein, Mittel, Volle Breite, schlanke Leiste, Text neben dem Foto): umgesetzt und hochgeladen** (2026-12-24, Checkliste Handy und iPad beim Nutzer offen).
  Neu gewählte Fotos kommen als „Mittel“ (Wunsch 2026-12-24).
  Verhalten in ARCHITEKTUR.md „Fotogröße und Seite“. Ersetzt den Griff und die Größen Groß/Automatisch; vorhandene Notizen unverändert (Test).
  Keine DB-Änderung, keine Pakete, 634 Tests, Browser-Test (360, 820, 1280 px) mit erfundenen Konten, Prüfagent.
  **Animationen in der übrigen App (Teil 2): umgesetzt und hochgeladen** (2026-12-24; Nutzer hat Kalender, Notizfotos und Animationen auf Samsung und iPad getestet: läuft flüssig, passt). Regeln in DESIGN.md „Bewegung“, Baustein
  `shared/ui/list-motion.tsx` (Rechnung mit Tests in `list-motion-plan.ts`), `shared/lib/motion.ts`, `shared/lib/stable.ts` (Einkaufszeilen zeichnen nur
  bei eigener Änderung neu). Mit 300 Einträgen gemessen: höchstens 12 bewegte Elemente. Keine DB-Änderung, keine Pakete, 640 Tests, Browser-Test (360, 820,
  1280 px) mit erfundenen Konten, Prüfagent. Flüssigkeit auf dem Samsung-Handy testet der Nutzer.
  **Seitenleiste anpassbar, Einstellungen fest unten (iPad/PC): umgesetzt und hochgeladen** (2026-12-24, Checkliste iPad/PC beim Nutzer offen). Eigenes Feld `layout.side`, unabhängig
  von der Handy-Leiste; Zahnrad auf der Startseite nur noch am Handy (ersetzt die Entscheidung vom 2026-12-23). Verhalten in DESIGN.md §4. Keine DB-Änderung,
  Neue Bereiche erscheinen einmalig auch in angepassten Leisten (`withNew`), am Handy nur bei freiem Platz. Keine Pakete, 652 Tests, Browser-Test (360, 820, 1280 px) mit erfundenen Konten, Prüfagent.
  **Kalender-Bedienung, Schritt 2 (Termine verschieben): umgesetzt und hochgeladen** (2026-12-24, Checkliste Samsung, iPad und Firefox beim Nutzer offen). Lange drücken (Maus: sofort)
  und ziehen in Zeitleiste, auf die Wochenleiste und im großen Monat; „Rückgängig“ über `notify.undo`, bei Benachrichtigungen „Keine“ also nicht (Wunsch 2026-12-24,
  gilt für die ganze App). Verhalten in ARCHITEKTUR.md „Termine verschieben“. Keine DB-Änderung, keine Pakete, 678 Tests, Browser-Test (360, 820, 1280 px, auch Gast) mit
  erfundenen Konten und nachgestellten Berührungen, Prüfagent (Befunde behoben). Echte Fingergesten testet der Nutzer. **Danach: 6c.**
  Verschieben vom Nutzer auf Samsung, iPad und PC bestätigt, **Kalender „erst mal fertig“** (2026-12-24).
  **Import, Schritt 1 (Homebase-Export einlesen, zurücknehmen, monatliche Export-Erinnerung): umgesetzt und hochgeladen** (2026-12-24, Handytest bestanden;
  Schritt 2, Kalenderdatei .ics, auf Wunsch vorerst weggelassen). Plan in VISION 6.6, Verhalten in ARCHITEKTUR.md „Import“. Keine DB-Änderung, keine Pakete.
  711 Tests, Browser-Test (360, 820, 1280 px, auch Gast und offline) mit erfundenen Konten, Prüfagent (Befunde behoben, nachgeprüft). **Jetzt Finanzplaner:** Plan und Vorschau (`docs/vorschau-finanzen.html`) bestätigt (VISION 6.3, **Gäste sehen Finanzen gar nicht**). `0021_finanzen` am 2026-12-24
  **angewendet** (Rechte-Test 323/323 im Probelauf, Vorher/Nachher gleich, Advisors ohne neue Befundarten). **App-Teil von Teil 1: umgesetzt und hochgeladen** (2026-12-25, Checkliste Handy und iPad beim Nutzer offen; `src/modules/finance/`,
  `LOCAL_DB_VERSION` = 12, 785 Tests, Browser-Test 360/820/1280 px auch offline und mit Rollenwechsel zum Gast, Prüfagent, Befunde behoben; Verhalten in ARCHITEKTUR.md „Finanzen“).
  **Sicherheits-Block (VISION 6.3a, Plan bestätigt 2026-12-25):**
  - **Teil 1 (Passwort ändern, andere Geräte abmelden, Content-Security-Policy): umgesetzt und hochgeladen** (2026-12-25, `1d2e372`, Checkliste Handy und iPad beim Nutzer offen). Keine DB-Änderung, keine Pakete, 799 Tests,
    Browser-Test mit gebauter App und erfundenen Konten (360, 820, 1280 px; Signale, Fotos, App-Update unter der CSP), Prüfagent. ARCHITEKTUR.md §7.
  - **Teil 2 (Zwei-Faktor): `0022_zwei_faktor` angewendet** (2026-12-25; Probelauf **349/349**, Text byte-gleich mit der Datei, alle Konten sehen gleich viel wie vorher,
    Advisors ohne neue Befundarten: Leaked Password, INFO invitation_attempts, 7× Unused Index). Echte Anmeldung danach vom Nutzer bestätigt, Protokolle sauber.
    **Neue `homebase-delete-account` veröffentlicht** (2026-12-25, Version 2, `verify_jwt` aus). Löschen ohne Zwei-Faktor vom Nutzer mit Testkonto
    bestätigt, Protokolle sauber. **App-Teil: umgesetzt und hochgeladen** (2026-12-25, `bfed74b`). 
    **OFFEN – Test 2: Zwei-Faktor einrichten, an-/abmelden und Konto löschen mit Code mit einem Testkonto (+test2), noch offen** (Nutzer macht ihn später, Stand 2026-12-25).
    Bis dahin soll er Zwei-Faktor nicht im eigenen Konto einschalten. Testkonto und Haushalt „Probe Zwei-Faktor“ dafür neu anlegen (beide gelöscht). Code `shared/auth/secondFactor.ts`, `TwoFactorDialog.tsx`, Verhalten in ARCHITEKTUR.md §7. Keine DB-Änderung, keine Pakete, 818 Tests,
    Browser-Test (360, 820, 1280 px) mit erfundenen Konten und der echten Serverfunktion auf dem Testserver, Prüfagent (Befunde behoben). Ersatzcodes weggelassen (bei Supabase experimentell).
  - **Teil 3 (Passwort vergessen, eigenes Postfach): später** (Wunsch 2026-12-25).
  **Finanzen Teil 2 (Budgets, Einmaliges, zwei Diagramme, Abbuchungen und Fristen im Kalender): umgesetzt und hochgeladen** (2026-12-25, Checkliste Handy und iPad
  beim Nutzer offen). Entscheidungen F–H in VISION 6.3, Verhalten in ARCHITEKTUR.md „Finanzen, Teil 2“. Keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt 12, 838 Tests,
  Browser-Test (360, 820, 1280 px, auch Gast und offline) mit erfundenen Konten, Prüfagent (Befunde behoben).
  Entschieden: Alte Commits bleiben, wie sie sind, kein Umschreiben der Git-Geschichte.
  **Begrüßung kürzer, Zahnrad fest in der Datumszeile: umgesetzt und hochgeladen** (2026-12-25, `edabf68`).
  **Globale Suche und „Schnell hinzufügen“: umgesetzt und hochgeladen** (2026-12-25, `bd13026`, Checkliste Handy und iPad beim Nutzer offen). Plan mit zwei Ergänzungen in VISION 6.6a,
  Verhalten in ARCHITEKTUR.md „Globale Suche“. Keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt 12, 862 Tests, Browser-Test (360, 820, 1280 px, auch Gast und
  offline) mit erfundenen Konten, Prüfagent (Befunde behoben).
  **Rezepte und Essensplan (Phase 8), Plan bestätigt** (2026-12-25, VISION 6.4). **Teil 1: umgesetzt und hochgeladen** (2026-12-25, Checkliste Handy und iPad beim Nutzer offen). Modul `src/modules/recipes/`,
  `LOCAL_DB_VERSION` = 13, keine Pakete, 1031 Tests, Browser-Test (360 px, auch Gast und offline; Ansicht auch 820 und 1280 px) mit erfundenen Konten, Prüfagent (Befunde behoben,
  Mengenregel Zeile für Zeile bestätigt). Verhalten in ARCHITEKTUR.md „Rezepte, Teil 1“.
  **`0023_rezepte` angewendet** (2026-12-25; Probelauf **387/387**, Text byte-gleich mit der Datei, alle 20 bisherigen Tabellen, Konten, Dateien und Regeln vorher und nachher gleich,
  Advisors ohne neue Befundarten: Leaked Password, INFO invitation_attempts, 16× Unused Index). **Serverfunktion `homebase-clean-household` veröffentlicht** (2026-12-25, Version 1,
  `verify_jwt` aus; prüft Anmeldung, Eigentümer und zweiten Faktor selbst; live geprüft: ohne echte Anmeldung 401). Neues Rezept überschreibt nie ein vorhandenes (`saveRecipe`, mit Tests).
  **Neue Startseite (Handy: Symbole in 4 Spalten mit Pinnwand „Heute“; iPad/PC: gleich große Kacheln, Rezepte- und „Heute“-Kachel): umgesetzt und hochgeladen** (2026-12-26, `c9c2c64`, Checkliste Handy und iPad beim Nutzer offen).
  Plan in VISION 6.6b, Verhalten in ARCHITEKTUR.md „Startseite“ und DESIGN.md §4. Handy-Leiste = „Start“ + bis zu vier Bereiche, „Alle“ nur noch auf iPad/PC. Keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt 13,
  1041 Tests, Browser-Test (320, 360, 375, 820, 1280 px, auch Gast und offline) mit erfundenen Konten und nachgestellten Berührungen, Prüfagent (Befunde behoben). Echte Fingergesten testet der Nutzer.
  **Symbolgröße, Seitenleiste direkt bearbeiten, Kachelgrößen (VISION 6.6c, Plan bestätigt 2026-12-26): Teil 1 umgesetzt und hochgeladen** (2026-12-26, Checkliste Handy und iPad beim Nutzer offen; **Teil 2 erst nach seiner Rückmeldung**).
  Handy 3/4/5 Symbole je Reihe, Seitenleiste und Kacheln wie der Handy-Homescreen bearbeiten, Kalender und Finanzen in Klein/Breit/Groß. **Finanzen starten klein und zeigen dort keine Abbuchungen (erst ab Breit), nur der Kalender startet breit.** Verhalten in
  ARCHITEKTUR.md „Startseite“, Regeln in DESIGN.md §4. Keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt 13, 1050 Tests, Browser-Test (360, 820, 1100, 1280 px, auch Gast und offline) mit
  erfundenen Konten und nachgestellten Berührungen, Prüfagent (Befunde behoben). Echte Fingergesten testet der Nutzer. Danach Teil 2 davon: Breit/Groß für die übrigen Bereiche.
  **Block A (Startseite am Handy neu, Breit/Groß für Einkauf, Aufgaben, Vorrat, Notizen, Rezepte): umgesetzt und hochgeladen** (2026-12-26, `9e882d8`, vom Nutzer getestet: passt). Plan und Entscheidungen in VISION 6.6d,
  Verhalten in ARCHITEKTUR.md „Startseite“, Regeln in DESIGN.md §3 „Luft“ und §4. Keine Handy-Leiste mehr, dafür Haus-Symbol oben links; Widgets; Wölkchen am Handy nur bei Problemen; Begrüßung überall weg.
  Weggefallen ist nur der **Name für die Begrüßung**, der Anzeigename im Haushalt (`display_name`) bleibt samt Einstellung unverändert. Keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt 13, 1060 Tests,
  Browser-Test (320, 360, 375, 820, 1024, 1280 px, auch Gast und offline) mit erfundenen Konten und nachgestellten Berührungen, Prüfagent (Befunde behoben, nachgeprüft). Zurück schließt jetzt überall
  zuerst das oberste Blatt (`shared/lib/backCloses.ts`; neue Blätter mit `useHistoryOverlay` brauchen `ownStep`). Echte Fingergesten testet der Nutzer.
  **Nichts geht still verloren (Wunsch 2026-12-26):** Blätter und Fenster mit Ungespeichertem fragen „Änderungen verwerfen?“. **Jedes neue Formular in einem Blatt braucht `useUnsaved` mit allen Feldern**
  (`shared/lib/unsaved.ts`, ARCHITEKTUR.md „Ungespeichertes“); Rezepte behalten den Entwurf, Notizen speichern von selbst.
  **iPad wie Handy, Handy nur hochkant (VISION 6.6e): umgesetzt und hochgeladen** (2026-12-28, `bc4bfe7`, vom Nutzer getestet 2026-12-28). **Regel: Das iPad sieht 1:1 aus wie das Handy, keine Seitenleiste und in keinem Bereich zwei Spalten, auch quer
  nicht.** Das Gerät entscheidet (`shared/lib/device.ts`, CSS `app:`/`pc:`/`pc-wide:`, `useIsApp`), nicht die Breite; neue Bereiche nie mit `md:`/`lg:` für Aufbau. iPad mit eigener Anordnung (`pad…` in
  `settings.layout`, folgt anfangs dem Handy), Widgets dort auch Breit und Groß. Verhalten in ARCHITEKTUR.md „Startseite“, DESIGN.md §4. Keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt 13, 1074 Tests, Prüfagent (Befunde behoben), Browser-Test
  (375, 507, 640, 744, 820, 1180, 1280 px, auch Gast und offline) mit erfundenen Konten und nachgestellten Geräten. Echtes iPad, Drehen und Sperre testet der Nutzer.
  **▶ Ab hier gilt der „Fahrplan ab Januar“ (Wunsch 2026-12-28, VISION Abschnitt 7): zuerst alle Funktionen, das Aussehen der ganzen App ganz zum Schluss in einem eigenen Schritt; bis dahin keine großen Umgestaltungen.**
  Reihenfolge: **A Finanzen** → **B Sicherheits-Check** → Rest nach Vorschlag in VISION 7.4 (noch nicht bestätigt). Rezept-Import, Wochenplan und Kochen heißen jetzt Block G (VISION 6.4a, kein YouTube-Auslesen).
  **Block A (Finanzen vereinfachen): umgesetzt und hochgeladen** (2026-12-28, Checkliste Handy und iPad beim Nutzer offen, Plan bestätigt, VISION 6.3b, Verhalten in ARCHITEKTUR.md „Finanzen“). Monatswechsler, Übersicht, fünf Reiter mit „Zusammen“,
  Seltenes zählt nur im Abbuchungsmonat, Einmaliges in seinem Monat, „Monatlich zurücklegen“, Schalter „Budgets einrechnen“ (`layout.financeBudgets`), neues Formular, Regel für alle Datumsfelder. Keine DB-Änderung, keine Pakete,
  `LOCAL_DB_VERSION` bleibt 13, 1077 Tests, Browser-Test (375, 820, 1180, 1280 px, auch Gast und offline) mit erfundenen Konten, Prüfagent (Befunde behoben). Datumsfelder auf echtem iPhone/iPad testet der Nutzer. 
  **Block B (Sicherheits-Check): alle vier Wege durchgeführt** (2026-12-28, VISION 6.3c), nichts Dringendes gefunden; Verbesserungen bestätigt und **umgesetzt und hochgeladen** (2026-12-28, `184450b`, 1087 Tests, Browser-Test, Prüfagent; Checkliste beim Nutzer offen); `0024_absichern` **angewendet** (2026-12-28; Probelauf **400/400**, Rückweg `supabase/notfall/0024_zuruecksetzen.sql` geprüft, Text byte-gleich mit der Datei, alle Tabellen, Konten, Dateien und Regeln vorher und nachher gleich, Advisors ohne neue Befundarten: Leaked Password, INFO invitation_attempts, 7× Unused Index). Akzeptierte Risiken in VISION 6.3c. Funde, die sich ausnutzen lassen, nur im Chat, nie ins Repo, bis sie behoben sind.
  **OFFEN beim Nutzer (Anleitungen am 2026-12-28 gegeben):** (1) Klick-Liste für die Einstellungen in Supabase und GitHub, (2) Zwei-Faktor-Test mit Testkonto (= Test 2 oben).
  Beides macht der Nutzer in den nächsten Tagen und meldet sich, wenn etwas klemmt. Verbesserungen aus Block B und die kleinen Wünsche hat er getestet: passt (2026-12-29).
  **▶ Block J, erster Teil („Passwort vergessen“, Sicherung mit Fotos): umgesetzt und hochgeladen** (2026-12-29, Plan mit den drei Empfehlungen bestätigt, VISION 6.3d, Verhalten in ARCHITEKTUR.md „Import“ und §7).
  Keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt 13, 1125 Tests, Browser-Test (375, 820, 1280 px, auch offline und mit Zwei-Faktor) mit erfundenen Konten, Prüfagent (Befunde behoben).
  Postfach und E-Mail-Texte hat der Nutzer eingerichtet (EINRICHTUNG.md 2.6, Adresse und Passwort nie ins Repo oder in den Chat), mit Testkonto bestätigt (Code, neues Passwort, Hinweis-Mail, Sicherung mit Foto, Import, Zurücknehmen);
  alle Mitglieder haben ihre Adresse geprüft. Offen beim Nutzer: ZIP-Datei auf dem iPad speichern und wieder auswählen. 
  **▶ Block C (Aufgaben einfacher, Putzplan als eigener Bereich, Wochendienst): umgesetzt und hochgeladen** (2026-12-30, `e806eb2`, Checkliste Handy, iPad und PC beim Nutzer offen; Plan mit allen vier Empfehlungen bestätigt, VISION 6.9, Verhalten in ARCHITEKTUR.md „Putzplan“ und
  „Wochendienst“). **`0025_wochendienst` angewendet** (2026-12-30; Probelauf in einem Durchgang **419/419**, Rückweg `supabase/notfall/0025_zuruecksetzen.sql` komplett geprobt: alter Stand exakt wiederhergestellt; Text byte-gleich mit der Datei,
  alle Tabellen, Konten, Dateien und Regeln vorher und nachher gleich, Advisors ohne neue Befundarten: Leaked Password, INFO invitation_attempts, 9× Unused Index). 
  **▶ Block D (Notizen: Zeichnen, Links, Farben, Aufnahmen, Menü beim langen Drücken): umgesetzt und hochgeladen** (2026-12-30, Checkliste Samsung und iPad beim Nutzer offen; Plan mit allen vier Empfehlungen und drei Ergänzungen bestätigt, VISION 6.10,
  Verhalten in ARCHITEKTUR.md „Notizen schreiben“, SYNC.md 7a, Farben in DESIGN.md). **`0026_notizen_farbe_aufnahmen` angewendet** (2026-12-30; Probelauf in einem Durchgang **444/444**, Rückweg
  `supabase/notfall/0026_zuruecksetzen.sql` komplett geprobt, Text byte-gleich mit der Datei, alle Tabellen, Konten, Dateien und bisherigen Regeln vorher und nachher gleich, Advisors ohne neue Befundarten: Leaked Password,
  INFO invitation_attempts, 7× Unused Index). Bilder hält der Server selbst bei 2 MB, nur Aufnahmen dürfen bis 5 MB (Speicher-Regel in 0026). Aufnahmen überall zuerst als WebM/Opus (32 kbit/s). `LOCAL_DB_VERSION` bleibt 14, keine Pakete, 1161 Tests,
  Browser-Test (375, 820, 1280 px, auch Gast und offline) mit erfundenen Konten, Prüfagent (Befunde behoben, nachgeprüft). Echtes Mikrofon, Stift und langes Drücken testet der Nutzer.
  Neues Modul `src/modules/cleaning/` (nur Oberfläche, Daten bleiben in `tasks`), `LOCAL_DB_VERSION` = 14, keine Pakete, 1138 Tests, Browser-Test (375, 820, 1280 px, auch Gast und offline) mit erfundenen Konten, Prüfagenten (App-Befunde behoben).
  Das Putzplan-Widget gefällt dem Nutzer noch nicht: in Phase 2 ansehen (VISION 7.2).
  **▶ Block G (Rezepte: Import von einem Link, Wochenplan, Kochen): umgesetzt und hochgeladen** (2026-12-31, Checkliste Handy, iPad und PC beim Nutzer offen; Plan mit allen vier Empfehlungen bestätigt, VISION 6.4a, Vorschau `docs/vorschau-rezepte-2.html`,
  Verhalten in ARCHITEKTUR.md „Rezepte, Block G“). **`0027` angewendet** (Probelauf **464/464**, Rückweg `supabase/notfall/0027_zuruecksetzen.sql` geprobt, Vorher/Nachher gleich, Advisors ohne neue Befundarten:
  Leaked Password, INFO invitation_attempts, 7× Unused Index). Serverfunktion **`homebase-import-recipe` veröffentlicht** (Version 2, `verify_jwt` aus, prüft Anmeldung, zweiten Faktor und Schreibrecht selbst).
  `LOCAL_DB_VERSION` bleibt 14, keine Pakete, 1291 Tests, Browser-Test (375, 820, 1280 px, auch Gast und offline) mit erfundenen Konten, Prüfagent (Befunde behoben). Ein echter Import von einer echten Seite, Teilen-Menü und Bildschirm-an testet der Nutzer.
  Vom Nutzer getestet (2026-12-31): Funktionen genau wie gewünscht. UI und UX der ganzen App sind noch nicht am Ziel, das kommt wie geplant in Phase 2.
  **▶ Block E (Startseite: Größe per Ziehen, feste Plätze): umgesetzt und hochgeladen** (2026-12-31, Checkliste Samsung, iPad und PC beim Nutzer offen; Plan mit allen drei Empfehlungen bestätigt, VISION 6.11, Vorschau `docs/vorschau-startseite-ziehen.html`,
  Verhalten in ARCHITEKTUR.md „Startseite“ und DESIGN.md §4). Keine DB-Änderung, keine Pakete, keine Serverfunktion, `LOCAL_DB_VERSION` bleibt 14, 1304 Tests, Browser-Test (320, 360, 375, 820, 1180, 1280 px, auch Gast und offline) mit erfundenen Konten und
  nachgestellten Berührungen, Prüfagent (Befunde behoben). Echte Fingergesten testet der Nutzer.
  **▶ Block H (Push-Benachrichtigungen), Schritt 1 (Grundlage, Testmeldung, täglicher Überblick): umgesetzt und hochgeladen** (2027-01-01, `00afee0`, Checkliste Samsung, iPad und PC beim Nutzer offen; Plan mit A bis D bestätigt, VISION 6.12, Vorschau `docs/vorschau-push.html`,
  Verhalten in ARCHITEKTUR.md „Benachrichtigungen“). **`0028_push` angewendet** (Probelauf in einem Durchgang **518/518**, Rückweg `supabase/notfall/0028_zuruecksetzen.sql` komplett geprobt, Text byte-gleich mit der Datei, alles Vorhandene vorher und
  nachher gleich, Advisors ohne neue Befundarten). Serverfunktion **`homebase-push` veröffentlicht** (Version 1, `verify_jwt` aus, prüft selbst; ohne Anmeldung, mit geratener Karte und von fremder Herkunft abgewiesen). Zeitplan läuft alle 5 Minuten fehlerfrei.
  App: `src/shared/push/`, `src/app/push/` („Dein Tag“, `#/heute`), `public/push-sw.js`, Einstellungen → Meldungen aufs Gerät. `LOCAL_DB_VERSION` bleibt 14, keine Pakete, 1335 Tests, Browser-Test (375, 820, 1280 px, auch Gast und offline) mit erfundenen Konten
  und nachgestellten Meldungen, voller Prüfagent (Befunde behoben, nachgeprüft). Echte Meldungen und das Antippen testet der Nutzer. Vom Nutzer auf Samsung, iPad und PC getestet (2027-01-01).
  **▶ Block H, Schritt 2 (Termin-Erinnerungen, Neues aus dem Haushalt, Ruhezeit): umgesetzt und hochgeladen** (2027-01-01, `d55c1e4`, vom Nutzer getestet). **`0029_push_erinnerungen` angewendet** (Probelauf in einem Durchgang **589/589**, Rückweg `supabase/notfall/0029_zuruecksetzen.sql` geprobt,
  Text byte-gleich mit der Datei, alles Vorhandene vorher und nachher gleich; Advisors: Leaked Password, INFO „RLS ohne Policy“ (6 gesperrte Tabellen, gewollt), 7× Unused Index, neu nur INFO „No Primary Key“ an `push_news`, harmlos). **`homebase-push` Version 2 veröffentlicht**
  (`verify_jwt` aus; ohne oder mit erfundener Anmeldung, mit geratener Karte und von fremder Herkunft abgewiesen). Zeitplan läuft fehlerfrei.
  App: Feld „Erinnerung“ im Termin, Ruhezeit und „Neues aus dem Haushalt“ in den Einstellungen, `shared/push/HouseholdGate.tsx`. `LOCAL_DB_VERSION` bleibt 14, keine Pakete, 1349 Tests, Browser-Test (375, 820, 1280 px, auch Gast und offline)
  mit erfundenen Konten, Prüfagent (Befunde behoben, nachgeprüft). Verhalten in ARCHITEKTUR.md „Benachrichtigungen, Schritt 2“.
  Block H vom Nutzer getestet: passt alles (2027-01-01). **▶ Block I („Was ist neu“ und Einführung): umgesetzt und hochgeladen** (2027-01-01, `40e55a2`, Checkliste Samsung, iPad und PC beim Nutzer offen, Plan mit A bis C bestätigt, VISION 6.13, Vorschau `docs/vorschau-neu-einfuehrung.html`,
  Verhalten in ARCHITEKTUR.md „Was ist neu und Einführung“, Code `src/shared/welcome/`). Keine DB-Änderung, keine Serverfunktion, keine Pakete, `LOCAL_DB_VERSION` bleibt 14, 1356 Tests, Prüfagent (Befunde behoben), Browser-Test (320, 375, 744, 1280 px, auch Gast) mit erfundenen Konten.
  **Bei jedem spürbaren Update eine Ausgabe in `shared/welcome/news.ts` ergänzen** (höchstens drei Punkte, `id` = Tag des Hochladens).
  **▶ Aufräumen verwaister Fotos und Aufnahmen: eingeschaltet** (2027-01-01, Plan mit A und B bestätigt, VISION 6.14, Regeln in SYNC.md 7a; Ausnahme von „Vorhandenes bleibt unangetastet“ nur für verwaiste Dateien). **`0030_dateien_aufraeumen` angewendet** (Probelauf in einem
  Durchgang **608/608**, Rückweg `supabase/notfall/0030_zuruecksetzen.sql` geprobt, Text byte-gleich mit der Datei, alles Vorhandene vorher und nachher gleich, Advisors ohne neue Befundarten: Leaked Password, INFO „RLS ohne Policy“ (jetzt 7 gesperrte Tabellen, gewollt), INFO „No Primary Key“ an
  `push_news`, 4× Unused Index). Serverfunktion **`homebase-clean-files` veröffentlicht** (Version 1, `verify_jwt` aus; ohne, mit falscher und mit geratener Karte abgewiesen). Gelöscht wird frühestens am 4. April 2027; 7 Dateien vermerkt. Das echte Löschen ist noch nie gelaufen: **Anfang April nachsehen.**
  **▶ Zweiter Sicherheits-Check (VISION 6.15): abgeschlossen** (2027-01-01), nichts Dringendes gefunden, Probelauf der Datenbank **1187/1187** wie erwartet, alles zurückgenommen. Vier kleine Verbesserungen gebaut (lange Texte in Notizen, Rezepten und im Import bleiben schnell, Rezept-Links ohne Name und Passwort); **umgesetzt und hochgeladen** (2027-01-01), `homebase-import-recipe` **Version 3 veröffentlicht** (`verify_jwt` aus; ohne und mit erfundener Anmeldung und von fremder Herkunft abgewiesen, byte-gleich mit der Datei). Keine DB-Änderung, keine Pakete, `LOCAL_DB_VERSION` bleibt 14, 1357 Tests, Browser-Test, Prüfagent.
  **Feste Regel (2027-01-01): Testdateien, die zeigen, wie man die App angreift, kommen nie ins Repo.** Tests und Doku beschreiben nur das normale Verhalten.
  **▶ Phase 2 (Aussehen, VISION 7.2): begonnen** (2027-01-01). Zweite Runde der Vorschau in `docs/vorschau-stil.html`: Leinen, Küche (Empfehlung) und Klingelschild, auf Handy, iPad und PC, hell und dunkel, Prüfagent eingearbeitet; an der App nur der Name geändert.
  Wünsche dazu: Charakter statt KI-Look, so wenig Text wie möglich, Datum auf der Startseite fällt weg, jedes Gerät für sich gestaltet. Offene Entscheidung: am iPad weiter „nie zwei Spalten“ oder Gruppen nebeneinander. Design-Skills (Hallmark, Unslop, Hairline) liegen nur lokal in `.claude/skills`, ohne Skripte, nie ausführen oder einchecken.
  **Warten auf die Wahl der Richtung**, danach zuerst das feste Designsystem in DESIGN.md, dann vier Blöcke (Startseite und Bausteine; Einkauf, Vorrat, Rezepte; Aufgaben, Putzplan, Kalender; Notizen, Finanzen, Rest).
  **Kleine Wünsche (2026-12-28): umgesetzt und hochgeladen** (`0ac0551`, vom Nutzer getestet). Finanz-Reiter auch per Wischen (Baustein `shared/ui/gesture-zone.tsx`, vom Kalender hierher verschoben), Bildlaufleiste an Handy und iPad überall ausgeblendet. Keine DB-Änderung, keine Pakete,
  1077 Tests, Browser-Test (375, 820, 1280 px) mit erfundenen Konten und nachgestellten Berührungen. Echte Fingergesten testet der Nutzer.
  Verlauf der letzten Bausteine:
  1) **Startseite, Zahnrad, Handy-Leiste: umgesetzt, hochgeladen** (2026-12-23, `58a42ef`; Handy-Checkliste 2026-12-23 ok).
     Entscheidungen: Startseite bearbeiten auf dem Handy als Blatt mit Schaltern (Entwurf C), auf PC/iPad als kompakte Liste (A);
     Einstellungen überall nur über das Zahnrad auf der Startseite; Handy-Leiste = „Start“, 0–3 frei gewählte Bereiche, „Alle“
     (Blatt mit allen Bereichen, dort „Leiste anpassen“). Gespeichert je Konto in `profiles.settings.layout`, keine DB-Änderung,
     `LOCAL_DB_VERSION` bleibt 10. Code: `shared/modules/layout.ts`, `LayoutProvider.tsx`, `app/layout/AreasSheet.tsx`,
     `dashboard/components/TilesEditor.tsx` (seit 2026-12-26 `TilesHome.tsx`); Zusammenführen zweier Geräte je Feld (SYNC.md 4g). 407 Tests, Browser-Test
     (360 px, 820 px, 1280 px) und Prüfagent ok. „Bereiche“ in den Einstellungen schaltet weiter je Gerät ganz ab.
  2) **Notizen: Formatierung direkt beim Schreiben sehen: umgesetzt und hochgeladen** (2026-12-23, Handy-Checkliste ok). Tiptap (`@tiptap/react`, `pm`, `starter-kit`, `extension-list`; `@tiptap/markdown` war freigegeben,
     wird aber nicht gebraucht). Keine DB-Änderung, `LOCAL_DB_VERSION` bleibt 10, gespeichert wird weiter Markdown. Code:
     `notes/rich/`, `notes/components/RichTextField.tsx` (ARCHITEKTUR.md „Notizen schreiben“). Öffnen speichert nie, Unberührtes bleibt
     Zeichen für Zeichen; Bilder und Fußnoten öffnen im einfachen Textfeld. 505 Tests, Browser-Test (360, 820, 1280 px) mit
     erfundenen Konten auf dem Testserver, Prüfagent ok (Befunde behoben).
  Die übrigen Punkte der gesammelten Handy-Checkliste (5b, Layout, 5c) hat er noch nicht einzeln bestätigt.
  3) **Ziele für die nächsten Bausteine (Wunsch 2026-12-23): festgehalten in `docs/VISION.md` Abschnitt 6**, gilt vor dem `PROJEKTAUFTRAG.txt`.
     Reihenfolge: **5d** (umgesetzt) → **5e** Fotos in Notizen (umgesetzt) → 6 Kalender → Import, der nie überschreibt → 9 Finanzplaner → 8 Rezepte → 11 Push.
     Dokumente (10) und ein eigener Bereich für Verträge entfallen. Keine Verbindung zwischen Einkauf und Finanzen. Mit „Vorschlag“ Markiertes ist unbestätigt.
  4) **5d: umgesetzt und hochgeladen** (2026-12-23, Handy-Checkliste beim Nutzer offen). Einstellungen nach
     Entwurf A (`settings/components/SettingsGroup.tsx`), Begrüßung mit Namen und Sprüchen (`shared/lib/greeting.ts`, Texte `greeting.*`;
     Name in `profiles.settings.layout.name`, sonst Anzeigename aus dem Haushalt, nie aus der E-Mail), Tabellen und Unterstreichen in Notizen
     (`notes/rich/table.ts`, `TableBar.tsx`, ARCHITEKTUR.md). Paket `@tiptap/extension-table` installiert (freigegeben). Keine DB-Änderung,
     `LOCAL_DB_VERSION` bleibt 10. 525 Tests, Browser-Test (360, 820, 1280 px) mit erfundenen Konten, Prüfagent (Befunde behoben).
     Austritt aus dem neuen Blatt mit Testkonten durchgespielt (Mitglied, einzige Eigentümerin). **Wunsch: keine Kaffee-Sprüche in der Begrüßung.**
  5) **5e (Fotos in Notizen): umgesetzt und hochgeladen** (2026-12-23). Handy-Checklisten 5d und 5e ok, danach Korrektur:
     Der Foto-Knopf bietet „Foto aufnehmen“ (`capture`) und „Aus Galerie wählen“ an wie bei den Artikelfotos (hochgeladen, Handytest ok).
     Platzhaltertext „Schreib einfach los …“ verschwindet jetzt bei jedem Inhalt (`isUntouched`, 561 Tests, hochgeladen).
     `0019_notizen_fotos` **angewendet**
     (Rechte-Test **277/277** im Probelauf; Advisors ohne neue Befundarten: Leaked Password, INFO invitation_attempts, 8× Unused Index). Keine neue Tabelle,
     `LOCAL_DB_VERSION` bleibt 10, keine neuen Pakete. Code: `notes/data/photos.ts`, `photoText.ts`, `notes/rich/photo.ts`, `shared/files` (`textColumns`); Verhalten in
     SYNC.md 7a. 560 Tests, Browser-Test (360, 820, 1280 px, auch Gast und offline) mit erfundenen Konten, Prüfagent.
  6) **Phase 6 (Kalender): Plan bestätigt** (2026-12-23, Entscheidungen in `docs/VISION.md` 6.2, Teile 6a/6b/6c). **6a begonnen:** `0020_kalender` am
     2026-12-24 **angewendet** (Rechte-Test **303/303** im Probelauf; Advisors ohne neue Befundarten: Leaked Password, INFO invitation_attempts,
     13× Unused Index). **App-Teil von 6a: umgesetzt und hochgeladen**
     (2026-12-24, Handy-Checkliste ok). Modul `src/modules/calendar/` (`/kalender`, untere Leiste), `LOCAL_DB_VERSION` = 11, 590 Tests, Browser-Test
     (360, 820, 1280 px, auch Gast und offline) mit erfundenen Konten, Prüfagent (Befunde behoben). Bekannte Grenze: Sind alle übrigen Tage einer Serie
     abgesagt, geht „Wieder eintragen“ nur noch direkt über „Rückgängig“. Verhalten in ARCHITEKTUR.md „Kalender“ und SYNC.md 4b. Keine neuen Pakete.
     **6b, Schritt 1 (fünf Ansichten Tag, Woche, Monat, Jahr, Agenda): umgesetzt und hochgeladen** (2026-12-24, Handy-Checkliste ok). Keine DB-Änderung,
     keine Pakete, 604 Tests, Browser-Test (360, 820, 1024, 1280 px, auch Gast) mit erfundenen Konten, Prüfagent (Befunde behoben). Verhalten in ARCHITEKTUR.md „Ansichten“,
     Entscheidungen A–E in VISION 6.2. Bundesland je Haushalt ändern nur Eigentümer.
  Plan an die Mitglieder angepasst und bestätigt (2026-12-22, alle sieben
  Empfehlungen übernommen: eine Person zuständig, Startseite = meine + nicht zugeteilte, reihum gleich in 5b, Vorbelegung
  Aufgaben fester Rhythmus / Putzplan ab Erledigung, Bereiche Küche/Bad/Wohnzimmer/Schlafzimmer/Flur/Draußen, Pakete für 5c ok).
  **5a (Aufgaben) ist umgesetzt und hochgeladen** (2026-12-22, `769029e`), Handy-Checkliste 2026-12-22 ok.
  **5b ist umgesetzt und hochgeladen** (2026-12-22, `20f5874`), Handy-Checkliste beim Nutzer offen. Vorlagen im echten gemeinsamen Haushalt vom Nutzer erlaubt (legt die App an). Danach 5c (Notizen). Plan bestätigt, Vorgaben: Einspringen zählt für die eingeteilte Person; „ab Erledigung“/„reihum“ für alle wiederkehrenden Aufgaben; eine Kategorie je Aufgabe. `0017_aufgaben_kategorien_putzplan.sql` und Rechte-Test (**244/244** grün)
  am 2026-12-22 **angewendet** (Advisors: Leaked Password, INFO invitation_attempts, 12× Unused Index). `LOCAL_DB_VERSION` = 9, 363 Tests. Kern: EINE Tabelle `task_categories` für Kategorien und Bereiche
  (`cleaning_area` = gehört zum Putzplan); `tasks`: `category_id`, `repeat_mode` ('after_done'), `rotation`; `task_completions.assigned_to`.
  Wichtig für die App (Prüfagent): Termin UND Person immer gemeinsam aus `effectiveDue` (speichern, abhaken, privat stellen, Kachel);
  bei „ab Erledigung“ kein BYDAY/BYMONTHDAY, nächster Termin mindestens 1 Tag nach dem abgehakten; neue Felder lokal `nullish`;
  Vorlagen wie im Einkauf (`BOOTSTRAP_UPDATED_AT`, Gäste legen nichts an, Gelöschtes zählt als vorhanden).
  **Umbau nach Wunsch vom 2026-12-22 (Layout): umgesetzt und hochgeladen** (2026-12-22, `1a448ca`; gemeinsame
  Handy-Checkliste für 5b, Umbau und 5c am Ende von 5c): Reiter „To-dos | Putzplan“ (gemerkt je Gerät), Putzaufgaben nur im Putzplan, Suche immer sichtbar,
  Kategorien und Bereiche getrennt, `PageHeader` hält Platz fürs Sync-Symbol (Regel in `DESIGN.md`). Keine DB-Änderung.
  Errechnete Termine (`autoDate`, `earliestDue`) nehmen nie ein Häkchen weg, nur ein von Hand gewähltes Datum.
  Bekannte Grenzen: 5a-Geräte zählen „reihum“ nicht weiter (SYNC.md); wird ein Termin von Hand vor einen schon erledigten gelegt,
  kann dieselbe Person zweimal hintereinander dran sein.
  - Migration `0016_aufgaben` angewendet (Rechte-Test **225/225** im Probelauf; Advisors ohne neue Befundarten: Leaked Password,
    INFO invitation_attempts, 13× Unused Index). `LOCAL_DB_VERSION` = 8, `date-fns` installiert, 337 Tests.
  - Modul `src/modules/tasks/` (`/aufgaben`, untere Leiste), `shared/recurrence/`, `shared/lib/days.ts` (ARCHITEKTUR.md).
  - Wartende Markierung `moved_to_private` ist gegen Downloads geschützt (`keepPending`), Konto-Prüfung je Anfrage
    (`ownAccessToken`), beides mit Tests (SYNC.md 4b). „Gemeinsam → nur für mich“ nur durch die anlegende Person, neue ID, kein Rückgängig.
  - Angezeigt und abgehakt wird immer der **wirksame Termin** (`tasks/data/due.ts`), nie direkt `due_on` aus der Zeile.
  - Export nimmt Privates nur auf Wunsch mit; Warnung vor dem Austritt; Text beim Konto-Löschen ergänzt.
  - Browser-Test (360 px + PC) mit nachgestelltem Server und erfundenen Konten; Prüfagent, Befunde behoben.
  Jeder Teil mit eigenem Handytest:
  **5a Aufgaben** (`0016`, `LOCAL_DB_VERSION` 8): `tasks` (Titel, Notiz, Fälligkeit, Uhrzeit, Wiederholung als
  RRULE-Teilmenge in `shared/recurrence/`, zuständig, `visibility`), `task_completions` (Historie); Ansichten Heute/
  Demnächst/Alle/Erledigt, Filter „Meine/Alle“, Kachel (max. 5), „Aufgaben“ in der unteren Leiste (Vorgabe im Auftrag).
  **5b Putzplan** (`0017`): Bereiche, „ab Erledigung“, reihum. **5c Notizen** (`0018`): Markdown, Tags, angeheftet, Abhak-Listen.
  Grundsätze: Zuständig/erledigt von = Verweis auf die Mitgliedschaft (`household_members.id`), nicht aufs Konto; Gäste nicht
  wählbar. „Gemeinsam → nur für mich“ = Umzug (alte Zeile löschen, private Kopie mit neuer ID), Server verbietet den
  direkten Wechsel. Private Zeilen: kein Realtime-Signal, beim Konto-Löschen **löschen** statt übergeben
  (`delete_account` erweitern). Erledigt-Zeile mit fester ID aus Aufgabe + Fälligkeit (kein Doppel bei zwei Offline-Geräten).
  Pakete: `date-fns` (freigegeben), `react-markdown` + `remark-gfm` (freigegeben, erst in 5c).
  **5c Notizen: umgesetzt und hochgeladen** (2026-12-22), Handy-Checkliste beim Nutzer offen. Plan bestätigt. `0018_notizen` am 2026-12-22 **angewendet** (Rechte-Test
  **263/263** im Probelauf; Advisors ohne neue Befundarten: Leaked Password, INFO invitation_attempts, 10× Unused Index).
  `LOCAL_DB_VERSION` = 10, 392 Tests, `react-markdown` + `remark-gfm` installiert. Modul `src/modules/notes/` (`/notizen`, unter „Mehr“;
  `?notiz=<id>`, `&modus=bearbeiten|neu`, `?stichwort=`, einmalig `?neu=notiz`), Kachel mit max. 5 angehefteten Notizen.
  Gleichzeitige Änderungen: `onCollision` in der Sync-Engine (SYNC.md 4f), `notes/data/copies.ts`. **Regel dort: im Zweifel lieber eine
  Kopie mehr als ein stiller Textverlust.** Privat stellen speichert den Entwurf nie vorher in die gemeinsame Zeile.
  Browser-Test (360 px + PC) mit erfundenen Konten; Prüfagent, Befunde behoben.
  Entscheidungen: A) neue Notizen stehen auf **„Nur für mich“** (die App setzt das, DB-Vorgabe bleibt household), umschaltbar beim
  Anlegen (im persönlichen Haushalt ohne Auswahl, dort liest niemand mit); B) angeheftet gilt für alle, die die Notiz sehen; C) bei gleichzeitiger Änderung gewinnt die neuere Fassung, die andere
  bleibt als private Kopie; D) gleichzeitige Offline-Häkchen in derselben Notiz: nur die neuere Fassung zählt; E) vorerst keine Fotos.
- **✅ Phase 7 (Haushaltsmitglieder) abgeschlossen** (2026-12-22, 7a–7e). Plan bestätigt am 2026-12-20, vorgezogen vor Phase 5 (deren Migrationsnummern verschieben sich).
  Reihenfolge: **7a** mehrere Haushalte + Wechseln (Migration `0011_haushalte`, Sync-Stand je Haushalt, alle Haushalte
  offline, Daten verlorener Haushalte lokal löschen) → Handytest → **7b+7c** Einladungen + Rollen/Verwaltung
  (`0012_einladungen`, `display_name` je Mitgliedschaft) → Test mit zweitem echten Konto → **7d** Realtime (nur
  „anstoßen“, Daten weiter über die Sync-Engine; `0013_realtime`) → später **7e** Konto löschen (eigener Plan).
  Entscheidungen: Rechte-Änderungen nur über geprüfte DB-Funktionen (online), persönlicher Haushalt privat (keine
  Einladung, kein Austritt, nicht löschbar), immer mind. ein Eigentümer, Gast = nur lesen (UI blendet Bearbeiten aus).
  Einladung per Link (`#/einladung?code=…`) oder Code (12 Zeichen, nur Hash in der DB), einmalig, gültig 1/7/30 Tage
  (Standard 7), zurückziehbar. Neue Konten über Edge Function `homebase-join` (Service-Role-Key nur in Supabase),
  **ohne E-Mail-Bestätigung, E-Mail zweimal eingeben**, **Fehlversuche begrenzen** (gegen Durchprobieren).
  Registrierung bleibt gesperrt. Konten gelten für das ganze Projekt „meine-apps“.
- **Phase 7a (mehrere Haushalte + Wechseln): abgeschlossen** (2026-12-19 hochgeladen, Handy-Checkliste 2026-12-20 ok).
  Migration `0011_haushalte` angewendet (Probelauf **131/131** grün; Advisors: nur Leaked Password, 17× Unused Index),
  `LOCAL_DB_VERSION` bleibt 6. Einstellungen → Haushalte (anlegen, umbenennen, löschen, wechseln), Wechsler auf der
  Startseite (Handy/Tablet) und in der Seitenleiste (PC, ab lg), erscheint erst ab 2 Haushalten. Sync lädt alle
  Haushalte (Stand je Haushalt `<tabelle>@<id>`), Upload-Sperre für fremde Haushalte/Mitgliedschaften
  (`uploadable`, SYNC.md 4e), Aufräumen verlorener Haushalte nur mit Nachweis und nach erfolgreichem Lauf.
  Fix: Eingeladene ohne persönliche Mitgliedschaft bekommen trotzdem ihren persönlichen Haushalt (Test). 245 Tests.
  **Für 7b vorgemerkt (Prüfagent):** Policy „household_members: anlegen“ zusätzlich auf
  `household_id = personal_household_id()` beschränken (+ Rechte-Test); Gäste dürfen keine Vorlagen anlegen
  (`ensureShoppingDefaults`/`ensurePantryDefaults`) und nichts schreiben; optional alte `_sync_state`-Schlüssel ohne `@` löschen.
- **Phase 7b+7c (Einladungen, Rollen, Verwaltung): abgeschlossen** (2026-12-20 hochgeladen `37410a1`, Test mit zweitem Konto ok).
  Migration `0012_einladungen` angewendet (Probelauf **166/166** grün; Advisors: Leaked Password, INFO „RLS ohne Policy“ auf
  `homebase_private.invitation_attempts` = gewollt kein Zugriff, 22× Unused Index). Policy-Lücke aus 7a geschlossen.
  Serverfunktion **`homebase-join`** veröffentlicht (`verify_jwt` aus, nur erlaubte Herkunft, IP aus `cf-connecting-ip`,
  als HMAC mit dem Secret **`HOMEBASE_JOIN_IP_SECRET`**, das **nur in Supabase** liegt, nie im Code/Repo/Chat).
  App: Einstellungen → Mitglieder (`settings/components/MembersSection.tsx`, `InviteDialog.tsx`), öffentliche Seite
  `#/einladung?code=…` (neues Konto oder Anmelden), geschützt `#/haushalt-beitreten`, Logik in
  `shared/household/invitations.ts`. Nach dem Beitritt `resetFoundationCursors` (sonst kommt ein älterer Haushalt nie an).
  Gast: `canWrite` im DataProvider, Bearbeiten ausgeblendet, `putRow` wirft `AppError('guest.readOnly')` (Bild-Transaktionen
  enthalten deshalb `household_members`), keine Vorlagen. 257 Tests, Browser-Test angemeldet (360 px + PC) und Prüfagent.
  Danach (Wunsch 2026-12-20): Teilen-Text enthält Hinweis „Link in Chrome/Safari öffnen, nicht in WhatsApp“, am PC ohne
  Teilen-Menü Knopf „Einladungstext kopieren“; Installationsanleitung für Eingeladene in `EINRICHTUNG.md` 5a.
  **Seit 2026-12-20 gibt es echte Mitglieder** (zwei eingeladene Personen in einem echten gemeinsamen Haushalt) → Regel unten.
- **Phase 7d (Realtime): abgeschlossen** (2026-12-20 hochgeladen; Handy-Test mit 2 Geräten offen, der Nutzer holt ihn nach, Stand 2026-12-22).
  Migrationen `0013_realtime` und `0014_realtime_absichern` (restrictive Regeln nur für `homebase:`-Kanäle, gegen
  offene Regeln anderer Apps im Projekt) angewendet (Probelauf **185/185** grün; Advisors ohne neue Befundarten: Leaked Password, INFO
  invitation_attempts, 18× Unused Index). Signal je Befehl und Haushalt auf privatem Broadcast-Kanal
  `homebase:household:<id>`, nur `{t, s}`; App `shared/sync/realtime.ts` (ein Kanal je Mitgliedschaft, nach jedem
  Lauf abgeglichen, 1 s gebündelt, eigenes Echo per session_id übersprungen, im Hintergrund zu). 60-s-Takt bleibt.
  Neue Haushalts-Tabellen brauchen die beiden Trigger `realtime_insert`/`realtime_update` (DATENBANK.md). 268 Tests.
  Toter Kanal wird nach dem nächsten Sync-Lauf neu geöffnet. Grenzen in SYNC.md 9.
  Browser-Test nur im Test-Haushalt „Probe 7d“ (danach über die App gelöscht).
- **Weniger Meldungen (2026-12-20, Wunsch des Nutzers; hochgeladen `d26cfc8`, Handy-Test 2026-12-21 ok):** alle Meldungen über
  `shared/ui/notify.ts` (Regel in `DESIGN.md` „Meldungen“), Rückgängig nur bei Löschen/Entfernen/Aufbrauchen/
  automatischem Nachkaufen (4 s), selbstverständliche Aktionen ohne Meldung, Einstellungen → Hinweise
  „Alle / Weniger / Keine“ je Gerät (`homebase.notices`). 274 Tests.
- **Phase 7e (Konto löschen): abgeschlossen** (2026-12-22 hochgeladen `877a7d4`, echter Löschtest des Nutzers ok; Verhalten in `DATENBANK.md` §7, SYNC.md 8).
  Migration `0015_konto_loeschen` angewendet (2026-12-21, Rechte-Test **200/200** in einem Durchgang; Advisors ohne neue
  Befunde: Leaked Password, INFO invitation_attempts, 6× Unused Index). Serverfunktion `homebase-delete-account`
  veröffentlicht (`verify_jwt` aus, prüft Anmeldung und Passwort selbst). `LOCAL_DB_VERSION` = 7 (hochgeladen `1f3feab`),
  „Ehemaliges Mitglied“ statt Name. Dialog mit Übersicht, Sperre, Passwort, Warnung bei nicht Übertragenem, klaren
  Abbruchmeldungen und „Erneut versuchen“.
  **Feste Regel (2026-12-22): Lokale Daten nur löschen bei bewusstem Abmelden oder bestätigter Löschung/Zugriffsende.**
  Abgelaufene Sitzung: App bleibt mit lokalen Daten benutzbar und bittet um neue Anmeldung (`AuthState.expired`).
  303 Tests, Browser-Test (360 px) mit erfundenem Konto und nachgestellten Serverantworten.
  Beide Nachbesserungen (`ownSessionStored`, `settleDevice`) am 2026-12-22 vom Prüfagenten geprüft: ok.
  **Entfällt (2027-01-01):** Server-Abfrage „gibt es dieses Konto noch?“. War die Sitzung beim Löschen des Kontos schon abgelaufen,
  löscht man die Daten auf dem Gerät von Hand (SYNC.md 8).
- **Phase 4c/4d: Plan bestätigt** (2026-12-19). Entscheidungen: Startansicht = zuletzt gewählter Lagerort (je Gerät,
  beim ersten Mal „Alle“), Gefrier-Lagerort = Schneeflocken-Symbol, Wischgesten erst nach Praxistest.
  **4c (ohne DB-Änderung):** Lagerorte wie Listen (Wechsler, Übersicht „Alle Lagerorte“, Ansicht „Alle“ mit „Läuft bald
  ab“/„Nachkaufen“; Eintragen landet im gewählten Lagerort; `?ort=<id>|alle|ohne`), Suche, Sortierung (Ablaufdatum/Name/
  Kategorie, je Gerät), Auswahlmodus (aufbrauchen, Lagerort ändern, nachkaufen; mit Rückgängig), Teilmengen abziehen
  (mit g↔kg/ml↔l), Umbenennen (Umzug) und Artikelfoto im Bearbeiten-Blatt, **fehlende Menge beim Nachkaufen**:
  - Fehlende Menge = Mindestbestand − Vorrat in der Einheit des Mindestbestands (Posten ohne Menge = 1 Stück),
    aufgerundet (1,5 → 2). Nur für zählbare Einheiten (alles außer g, kg, ml, l, auch eigene Einheiten);
    bei g/kg/ml/l weiter ohne Menge.
  - Gilt beim automatischen Unterschreiten und beim Knopf „Nachkaufen“. Steht der Artikel schon offen auf der Liste,
    wird seine Menge auf die fehlende Menge **erhöht, nie verringert**; kein zweiter Eintrag.
  - Fenster „Nachkaufen“: fehlende Menge vorausgefüllt und änderbar; ohne Mindestbestand Feld leer und freiwillig.
  - Akzeptierte Grenze: Von Hand auf der Liste verkleinerte Menge darf beim nächsten Unterschreiten wieder steigen.
  - Beispiel: Mindestbestand 3 Packungen Milch, Vorrat 1 → „2 Packungen Milch“; noch eine verbraucht → „3 Packungen“.
  **4d (Migration 0010, SQL vorher zeigen):** Gesamtbild je Lagerort mit Aufnahmezeitpunkt (`storage_locations.image_path`,
  `image_taken_at`, Foto-Ordner `vorrat`), „Weggeworfen“ (`pantry_stock.outcome`, Liste „oft weggeworfen“, 90 Tage),
  Haltbarkeit je Artikel (`items.shelf_life_days`, Vorschlag fürs Ablaufdatum), „Eingefroren am“ (`pantry_stock.stored_on`).
- **Entfällt (Wunsch 2027-01-01):** Vorrat mit Wischgesten, „Geöffnet am“ und Inventur-Modus; .ics-Import.
- Dev-Server-Hinweis: Nach Änderungen an `database.ts` kann Vite eine alte Fassung ausliefern → Seite neu laden,
  notfalls Dev-Server neu starten.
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
- **Feste Arbeitsweise (2026-12-26): größere Blöcke.** (1) Einmal Plan und Vorschau für den ganzen Block, alle offenen Fragen auf einmal. (2) Nach der Freigabe den Block komplett bauen;
  kleine Entscheidungen zu Design und Bedienung selbst nach `DESIGN.md` treffen und berichten, nur fragen, wenn etwas schwer rückgängig zu machen ist oder Wünsche verändert. (3) Ein Bericht mit
  Prüfagent-Ergebnis und einer gemeinsamen Checkliste, dann einmal nach dem Hochladen fragen. Alle festen Regeln unten gelten weiter. Die Blöcke A bis J stehen in VISION Abschnitt 7.
- **Vorher fragen** bei: Pakete installieren, DB-Tabellen anlegen/ändern, zu GitHub hochladen, Dateien löschen.
- **Feste Regel (2026-12-15):** Keine Pakete oder Werkzeuge installieren oder herunterladen, ohne vorher zu fragen –
  auch nicht vorübergehend per `npx`, `npm exec`, `pnpm dlx` o. Ä. Nur Werkzeuge aus `node_modules` des Projekts nutzen
  (`npx --no-install …`). Keine Formatierungswerkzeuge über ganze Dateien laufen lassen; Änderungen von Hand und
  danach mit `git diff` prüfen, dass nur das Gewollte geändert ist. (Anlass: `npx prettier` wurde ungefragt geladen,
  hat ItemManager.tsx umformatiert, Norton hat die Datei daraufhin unter Quarantäne gestellt.)
  **Jedes schreibende SQL** (auch Aufräumen von Testdaten) vorher im Chat zeigen, unberührte Tabellen nennen, auf OK warten.
- Einfach vor clever. Funktionierende Module nicht ohne Grund umbauen. Unklar → nachfragen.
- **Feste Regel (2026-12-20): Echte Daten nie anfassen.** Seit 7b gibt es echte Mitglieder: zwei eingeladene Personen
  in einem echten gemeinsamen Haushalt. Diesen Haushalt, seine Mitglieder, ihre Konten und alle Daten darin
  unverändert lassen (nicht darin testen, nichts umbenennen, keine Rollen ändern, kein schreibendes SQL, kein
  „Aufräumen“). Getestet wird nur in eigenen Test-Haushalten (Name z. B. „Probe …“/„Test …“) und mit Testkonten.
  Aufgeräumt wird nur, was eindeutig von Claude oder dem Nutzer zum Testen angelegt wurde. Im Zweifel, ob etwas
  echt ist: **vorher fragen**.
- **Feste Regel (2026-12-23, gilt dauerhaft): Alles, was schon existiert, bleibt unangetastet.** Das betrifft **alle** Haushalte
  des Nutzers (auch den echten gemeinsamen), alle Mitglieder und Konten und alle vorhandenen Daten: Einkaufslisten, Vorrat, Aufgaben,
  Putzplan, Notizen, Kategorien und Fotos. Keine Änderung, keine Umwandlung und kein Aufräumen an echten Daten. Getestet
  wird nur mit Testkonten in Test-Haushalten oder auf dem Testserver. Auch neuer Code darf Vorhandenes nicht nebenbei
  umwandeln: Öffnen oder Ansehen speichert nie etwas, gespeichert wird nur, was der Nutzer selbst ändert.
- **Feste Regel (2026-12-23): Keine echten Namen ins Repo** (es ist öffentlich): keine Haushalts- oder Personennamen, E-Mail-Adressen o. Ä. in
  Code, Tests, Doku, Entwürfen und Commit-Nachrichten. Beispiele heißen Alex, Kim, Robin, „Familie“, `…@example.com`.
- **Feste Regel (2027-01-01): Der Name ist „Homebase“**, nie in Großbuchstaben. Ausgenommen: angewendete Migrationen und Bezeichner im Code. Kommt eine neue Schrift in die App, dann selbst gehostet.
- **Feste Regel (2026-12-26): Luft vor Fülle.** Alles braucht genug Abstand und wirkt nie gequetscht: Abstände nur aus dem Raster, Text nicht abschneiden, weil es eng wird (lieber weniger zeigen oder scrollen),
  Innenabstand, wenige Schriftgrößen, lieber ein Element weniger. Gilt überall, Einzelheiten in `DESIGN.md` §3.
- **Feste Regel (2026-12-28): Übersicht nach jedem Block.** Ist ein Block fertig, also nach dem Hochladen, wenn der Nutzer testen soll, steht am Ende der Antwort eine kurze, verständliche Übersicht:
  (1) wo wir gerade stehen (Phase und Block im Fahrplan), (2) was gerade abgeschlossen wurde, (3) was er jetzt testen soll (Checkliste), (4) womit wir als Nächstes weitermachen.
- **Feste Regel (2026-12-31): Stand der Datenbank gehört immer in den Abschlussbericht,** schon vor der Frage nach dem Hochladen: (1) Probelauf (gelaufen? wie viele Prüfungen grün?), (2) angewendet (mit
  Vorher-nachher-Vergleich und Advisors)?, (3) Serverfunktionen (welche Version ist veröffentlicht, lehnt sie ohne Anmeldung ab?). Gab es keine Änderung, steht genau das da.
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
vite-plugin-pwa · Supabase · zod · date-fns · Vitest (Diagramme von Hand, kein Recharts) · GitHub Pages/Actions.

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
- Oberfläche liest/schreibt **nur lokal** (Dexie). Supabase nur über `shared/sync`, `shared/auth`, `shared/files`, `shared/push`.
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
gelöst, Teilen pro Liste eventuell später nachrüsten. Einkäufe fließen
**nicht** in die Finanzen ein (Wunsch 2026-12-23).

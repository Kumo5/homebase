# Offline-Speicherung und Synchronisation

Stand: Phase 1b, umgesetzt in `src/shared/sync/` (Engine, Transport, Status, Auslöser), `src/shared/db/`
(lokale Datenbank, Basis-Repository) und `src/shared/household/` (Erststart). Tests: `engine.test.ts`.

**Abweichungen bei der Umsetzung:**
- Die Outbox speichert **keine Kopie der Zeile** (`payload`), sondern nur `updated_at` der zu sendenden
  Fassung. Beim Upload wird die aktuelle Zeile aus der Datentabelle gelesen. Ergebnis wie geplant, aber
  ohne doppelte Daten.
- Nach einem verlorenen Upload-Konflikt holt die Engine die gewinnende Fassung **sofort** (`fetchRows`),
  statt auf den nächsten Download zu warten.
- Der Download-Stand (cursor) wird **je Seite** gespeichert. Das ist sicher, weil die Seiten nach
  (server_updated_at, id) sortiert sind; ein Abbruch kostet höchstens eine Seite.
- Lehnt der Server ein ganzes Paket dauerhaft ab, versucht die Engine die Zeilen **einzeln**, damit eine
  fehlerhafte Zeile die anderen nicht blockiert.
- Ein Upload-Fehler zählt nicht als Fehlversuch, solange eine frühere Tabelle (Eltern) selbst noch Einträge
  in der Outbox hat.
- Lokale Änderungen bekommen `updated_at` = jetzt, mindestens aber 1 ms nach der bisherigen Fassung
  (falls diese von einem Gerät mit vorgehender Uhr stammt).
- Der Sync-Knopf sitzt als Symbol in der Seitenleiste (Tablet/PC) bzw. oben rechts (Handy); die
  „Sync-Details“ stehen unter Einstellungen → Daten & Export.

---

## 1. Grundprinzip

1. Die Oberfläche **liest und schreibt nur lokal** (Dexie/IndexedDB). Sie wartet nie auf das Internet.
2. Jede lokale Änderung landet zusätzlich in der **Outbox** (Warteschlange).
3. Die **Sync-Engine** schickt die Outbox an Supabase (Upload) und holt danach neue Änderungen
   der anderen Geräte (Download).
4. Es gibt **eine** Sync-Engine für alle Module. Ein Modul meldet seine Tabellen nur per Konfiguration an:

```ts
registerSyncTable({
  name: 'shopping_list_entries',   // gleicher Name lokal und in Supabase (Schema homebase)
  schema: shoppingEntrySchema,     // zod: prüft Daten aus Supabase, bevor sie lokal gespeichert werden
  offline: 'full',                 // 'full' | 'queued' (siehe Abschnitt 7)
});
```

---

## 2. Lokale Datenbank (Dexie)

Je Benutzer **eine eigene** Datenbank `homebase-<user_id>`, damit sich auf einem gemeinsam genutzten
Gerät nie Daten zweier Konten mischen.

| Lokale Tabelle | Inhalt |
|---|---|
| eine je Datentabelle (z. B. `shopping_lists`) | dieselben Spalten wie in Supabase |
| `_outbox` | wartende Änderungen: `table`, `row_id`, `updated_at` (der zu sendenden Fassung, keine Kopie der Zeile), `attempts`, `next_attempt_at`, `last_error` |
| `_sync_state` | je Tabelle: `cursor` (letztes gesehenes `server_updated_at`), `last_success_at` |
| `_conflicts` | Protokoll überschriebener Änderungen (Tabelle, ID, verlorene und gewinnende Fassung, Zeitpunkt) |
| `_meta` | vorgesehen für Einstellungen dieses Geräts und „offline verfügbar“-Markierungen (in Phase 1b noch leer; Haushalt und Rolle liest die App aus den Tabellen `households`/`household_members`) |

### Schreiben (alle Module über das Basis-Repository)
Ein Schreibvorgang ist **eine Dexie-Transaktion** über Datentabelle + Outbox:
- Zeile speichern (`updated_at = jetzt`, beim Anlegen `id = crypto.randomUUID()`, `created_*`),
- Outbox-Eintrag für diese Zeile anlegen **oder ersetzen** (pro Zeile höchstens ein Eintrag mit der
  neuesten Fassung; zehnmal Abhaken erzeugt nur einen Upload).
Löschen = `deleted_at = jetzt` setzen (Soft Delete) und wie eine Änderung behandeln.
Die Oberfläche blendet Zeilen mit `deleted_at` aus. „Rückgängig“ setzt `deleted_at` wieder auf `null`.

---

## 3. Ablauf eines Sync-Laufs

```
sync():
  nur ein Lauf gleichzeitig (Sperre per Web Locks API, gilt auch über mehrere Tabs)
  wenn offline oder nicht angemeldet → abbrechen, Status anzeigen
  1. UPLOAD   für jede Tabelle: fällige Outbox-Einträge in Paketen (max. 200) per
              upsert(onConflict: id) mit Rückgabe: .select('id, updated_at')
              (created_by wird NICHT mitgeschickt, siehe Abschnitt 4a)
              Tabellen in der Reihenfolge ihrer Abhängigkeiten: households → household_members →
              profiles → Daten (Eltern vor Kindern, z. B. Listen vor Einträgen). Die Reihenfolge
              steht in der Sync-Registrierung; jede Tabelle nennt ihre Fremdschlüssel (`references`),
              und die Engine prüft beim Start, dass deren Tabellen vorher kommen (`checkUploadOrder`).
              Die Reihenfolge, in der der Nutzer Zeilen anlegt, spielt keine Rolle. Ein Fremdschlüssel- oder Rechtefehler, dessen
              Elternzeile selbst noch in der Outbox wartet, zählt nicht als dauerhafter Fehler.
              Antwort auswerten, je Zeile:
                - zurückgegeben mit gleichem updated_at → angekommen
                - fehlt in der Antwort (der Server hat sie als älter verworfen) → verloren:
                  verlorene Fassung in _conflicts protokollieren; der Download holt gleich die gewinnende
              Danach Outbox-Eintrag entfernen, ABER nur wenn er inzwischen nicht neuer geworden ist
                       (Vergleich updated_at; sonst bleibt er für den nächsten Lauf)
              Fehler → attempts+1, next_attempt_at = jetzt + Wartezeit, last_error merken
  2. DOWNLOAD für jede Tabelle: select * where server_updated_at > (cursor − 2 Min.)
              order by server_updated_at, id   (zweites Sortierfeld, damit an Seitengrenzen
              keine Zeile mit gleicher Uhrzeit verloren geht), in Seiten zu 500
              jede Zeile mit zod prüfen, dann einspielen (Regeln Abschnitt 4)
              cursor = größtes gesehenes server_updated_at (erst nach erfolgreichem Speichern)
  3. Status aktualisieren (zuletzt synchronisiert, wartende Änderungen, Fehler)
```

**Warum „cursor − 2 Minuten“?** Zwei fast gleichzeitige Speichervorgänge auf dem Server können in
anderer Reihenfolge sichtbar werden, als ihre Uhrzeit vermuten lässt. Die kleine Überlappung holt solche
Zeilen sicher ab. Doppelt geladene Zeilen schaden nicht, weil das Einspielen idempotent ist.

**Warum ist doppeltes Senden harmlos?** Upsert mit derselben `id` und demselben `updated_at` führt zum
gleichen Ergebnis, egal wie oft er ankommt. Neue Zeilen werden nie doppelt angelegt, weil die ID schon
im Browser feststeht.

**Abbruch mitten im Sync** (Tab zu, Verbindung weg): Outbox-Einträge werden erst nach bestätigtem Upload
entfernt, der Cursor erst nach erfolgreichem Einspielen weitergesetzt. Im schlimmsten Fall wird etwas
noch einmal gesendet bzw. geladen, und das ist harmlos (s. o.).

---

## 4. Konfliktregel: last write wins pro Datensatz

Verglichen wird `updated_at` (der Zeitpunkt der Änderung auf dem Gerät).

**Auf dem Server** (Trigger, siehe `DATENBANK.md`): Ein Upload mit älterem `updated_at` als dem
gespeicherten wird verworfen. So kann ein Gerät, das lange offline war, keine neueren Änderungen eines
anderen Geräts mit alten Daten überschreiben.

**Beim Download auf dem Gerät** für jede eingehende Zeile:
| Lokaler Zustand | Aktion |
|---|---|
| Zeile lokal unbekannt | übernehmen |
| keine wartende lokale Änderung | übernehmen, wenn `updated_at` neuer oder gleich |
| wartende lokale Änderung, lokal **neuer** | lokal behalten (wird beim nächsten Upload gewinnen) |
| wartende lokale Änderung, Server **neuer** | Server-Fassung übernehmen, Outbox-Eintrag verwerfen, **Konflikt protokollieren** |

Konflikte fallen also an **zwei** Stellen auf, und beide werden protokolliert: beim Upload (der Server
hat die eigene, ältere Fassung verworfen) und beim Download (eine noch wartende eigene Änderung wird von
einer neueren Server-Fassung überholt).

Protokollierte Konflikte sind in den Einstellungen unter „Überschriebene Änderungen“ einsehbar. Eine aufwendigere
Konfliktlösung (z. B. pro Feld zusammenführen) ist bewusst nicht geplant.

**Bekannte Grenze:** Geht die Uhr eines Geräts stark falsch, gewinnen dessen Änderungen zu oft bzw. zu
selten. Moderne Handys und PCs stellen die Uhr automatisch, deshalb nehmen wir das in Kauf. Den
*Download* betrifft das nicht, weil er sich nach der Server-Uhr richtet. Mehr als einen Tag Vorsprung gibt es nicht: Der Server
kürzt die Zeit (`0024`), die App übernimmt sie nach dem Upload (`settleUploaded`). Zeilen mit unlesbaren Zeiten werden übersprungen (`hasValidTimes`).

---

### 4a. Wer hat den Datensatz angelegt? (`created_by`)
`created_by` wird beim Upload **nie mitgeschickt**. Bei einer neuen Zeile füllt der Server es selbst
(`auth.uid()`), bei einer Änderung bleibt der alte Wert. Grund: Würde Mitglied B eine Zeile von A ändern
und dabei `created_by = A` mitsenden, lehnt die RLS-Regel „anlegen“ (`created_by = auth.uid()`) den
Upsert ab, denn Postgres prüft diese Regel bei einem Upsert immer. Lokal setzt das Gerät
`created_by` beim Anlegen trotzdem sofort auf die eigene Nutzer-ID, damit die Oberfläche es kennt.

### 4c. Artikel umbenennen, während ein anderes Gerät offline ist (Phase 3b)
Umbenennen ist ein **Umzug** auf einen neuen Artikel (`DATENBANK.md` Abschnitt 5). Damit dabei nichts verloren
geht, gelten drei Regeln:
1. **Server schützt den Umzug** (Trigger `items_zusammenfuehren`): Lädt ein Gerät, das den Umzug nicht kennt,
   den alten Artikel hoch, bleibt er umgezogen und gelöscht.
2. **Jedes Gerät repariert seine Einträge selbst** (`shopping/data/merge.ts`, `repairMergedEntries`), sobald es
   einen Umzug kennt: nach dem eigenen Umbenennen und nach jedem Abgleich (`useMergeRepair`). Einträge folgen der
   `merged_into`-Kette bis zum aktiven Artikel (Ketten wie „Toilettenpaier“ → „Toilettenpapier“ → „Klopapier“).
3. **Doppel werden deterministisch zusammengelegt:** Stehen danach zwei offene Einträge desselben Artikels auf
   einer Liste, gewinnt der älteste (`created_at`, dann `id`), auf allen Geräten gleich. Vom anderen wird
   übernommen, was dem Gewinner fehlt (Menge, bei gleicher Einheit die größere; Notizen werden verbunden;
   Kategorie und Geschäft, falls leer).
4. **Über Kreuz umbenannt** (A: X → Y, B offline: Y → X): Zeigen zwei Artikel aufeinander, wird der mit dem
   jüngsten Umzug wiederbelebt (bei Gleichstand die größere ID). Alle Geräte entscheiden gleich.

Abgedeckt in `src/modules/shopping/data/rename.test.ts` (Offline anlegen/ändern mit altem Namen, Zusammenlegen,
Kette, über Kreuz, ältere App-Version, Wiederbeleben).

**Vorrat (ab 4a):** Posten folgen der Kette genauso (`pantry/data/views.ts`, `repairMergedStock`), werden aber nie
zusammengelegt (jeder Kauf bleibt ein eigener Posten). Die Reparatur läuft, sobald die Vorrat-Seite oder die
Startseiten-Kachel offen ist (`useStockRepair`). Akzeptierte Grenze: Wird der alte Name wieder eingetippt, bevor ein
Gerät mit Vorrat-Daten den Umzug gesehen hat, lebt der alte Artikel wieder auf und seine Posten bleiben bei ihm.

**Mindestbestand (ab 4b):** `repairMergedMinimums` (`pantry/data/minimums.ts`) überträgt ihn auf den neuen Artikel
(neue Zeile mit dessen fester ID, alte bekommt `deleted_at`). Hat der neue Artikel schon einen, bleibt dieser.
Bis die Reparatur gelaufen ist, zählen Posten am alten Artikel schon zum neuen (`stockOfItem`).

**Mindestbestand → Einkaufsliste (ab 4b):** Nur eine **eigene Aktion** auf diesem Gerät (−1, Aufgebraucht, Menge
geändert, Mindestbestand gesetzt) kann einen Artikel auf die Liste setzen (`withRestockCheck`: Zustand vorher/nachher).
Der Abgleich mit anderen Geräten löst nie etwas aus. Steht der Artikel schon offen auf der Liste, passiert nichts.
Bekannte Grenze (akzeptiert 2026-12-17): Unterschreiten zwei Geräte offline gleichzeitig, kann er doppelt auf der Liste stehen.

### 4d. Priorität oder Geschäft gelöscht, während ein anderes Gerät sie zuweist (Phase 3c)
Gelöscht wird nur weich (`deleted_at`), Einträge werden **nicht** umgeschrieben. Weist ein Offline-Gerät einem
Eintrag eine Priorität zu, die inzwischen gelöscht ist, bleibt die Zuordnung gespeichert, die App zeigt den Eintrag
aber als „Normal“ (`effectivePriorityId`). Ein gelöschtes Geschäft gilt genauso als „ohne Geschäft“ (Eintrag bleibt
in jedem Filter sichtbar). „Rückgängig“ stellt beides vollständig wieder her. Kein Fremdschlüssel bricht, weil die
Zeile weiter existiert. Abgedeckt in `src/modules/shopping/data/phase3c.test.ts` (zwei Geräte).

Der Filter (Priorität/Geschäft) wird **nur auf dem Gerät** gemerkt (`localStorage`, je Haushalt) und nicht synchronisiert.

### 4e. Haushalte und Mitgliedschaften: nur herunterladen (Phase 7a, Migration 0011)
Rechte ändern sich nur über geprüfte Datenbank-Funktionen (`homebase.create_household`, `rename_household`,
`delete_household`, ab 0012 Einladungen/Rollen). Über den normalen Upload gehen nur der **persönliche Haushalt**
und die **eigene Eigentümer-Mitgliedschaft** darin (Erststart, auch offline). Dafür hat eine Tabelle die Angabe
`uploadable` (`src/shared/household/tables.ts`). Liegt trotzdem eine andere Zeile in der Outbox (z. B. durch
einen Programmfehler), schickt die Engine sie **nie**: Sie holt die Server-Fassung, schreibt sie lokal zurück
(die lokale Änderung landet als verlorener Konflikt im Protokoll) und entfernt den Outbox-Eintrag. Kennt der
Server die Zeile nicht, verschwindet nur der Eintrag. Offline bleibt er ohne Fehlversuch liegen. So hängt nie
etwas dauerhaft in der Warteschlange. Tests: `engine.test.ts`, Block „nur über Funktionen (0011)“.

**Mehrere Haushalte auf einem Gerät:** Die Engine lädt Haushalts-Tabellen für **alle** Haushalte mit aktiver eigener
Mitgliedschaft (`getHouseholdIds`, nach dem Download der Mitgliedschaften gefragt: ein neuer Haushalt kommt im selben
Lauf). Der Stand liegt je Tabelle und Haushalt (`_sync_state`: `items@<haushalt>`), damit ein später dazugekommener
Haushalt vollständig geladen wird. Nach jedem **vollständig erfolgreichen** Lauf (noch in der Sync-Sperre, Option
`afterSuccess`) räumt `purgeLostHouseholds` (`src/shared/household/purge.ts`) verlorene Haushalte vom Gerät:
Zeilen, Outbox-Einträge, Stand und lokale Bilder. Nur mit Nachweis: Die eigene Mitgliedschaft liegt lokal als
beendet vor und keine aktive im selben Haushalt. Fehlt sie bloß (halber Download), wird nichts gelöscht. Danach
werden die Stände von `households`/`household_members` zurückgesetzt (erneuter Beitritt lädt alles neu). Die eigene
beendete Mitgliedschaft bleibt als Merkzeichen, der persönliche Haushalt wird nie aufgeräumt. Der aktive Haushalt wird je
Gerät gemerkt (localStorage); ist er weg, wechselt die App in den persönlichen. Tests:
`src/shared/household/households.test.ts`.

**Beitreten (Phase 7b):** Haushalt und andere Mitglieder sind beim Beitritt meist älter als der Download-Stand von
`households`/`household_members`. Deshalb setzt die App nach `accept_invitation` diese Stände zurück
(`resetFoundationCursors`) und startet einen Lauf. **Gäste:** `putRow` (Basis-Repository) prüft die eigene Rolle im
Haushalt der Zeile und wirft `AppError('guest.readOnly')`, bevor etwas lokal oder in der Outbox landet
(Fundament-Tabellen ausgenommen). Jede Schreib-Transaktion muss deshalb `household_members` enthalten (siehe
`shared/files/store.ts`). Bekannte Grenze: Wird jemand zum Gast herabgestuft, während auf seinem Gerät noch
Änderungen warten, lehnt der Server sie ab; sie landen als Fehler/Konflikt im Protokoll.

### 4f. Notizen: Die andere Fassung geht nicht verloren (Phase 5c)
Auch bei Notizen gilt die neuere Fassung. Weil hier ganze Texte verloren gehen könnten, bleibt die andere aber als eigene Notiz
„… (andere Fassung)“ erhalten: privat, für die Person, auf deren Gerät es auffällt (`onCollision` in der Tabellen-Konfiguration,
`notes/data/copies.ts`).
- **Beim Download und bei abgelehntem Upload:** Die wartende eigene Fassung ist älter → sie wird zur Kopie.
- **Vor dem Upload** fragt die Engine bei solchen Tabellen die Server-Zeilen ab (`checkUnseen`): Liegt dort eine Fassung, die dieses Gerät
  nie gesehen hat (`server_updated_at` neuer als die gemerkte), und ist die eigene neuer, wird die fremde zur Kopie, bevor sie überschrieben
  wird. Nach dem Upload merkt sich das Gerät deshalb das `server_updated_at` der eigenen Fassung und vor dem Senden deren Änderungszeit
  (`_meta`, `sync.sent:…`): Geht nur die Antwort verloren, gilt die eigene Fassung nicht als fremd.
- **Woanders schon freigegeben oder privat gestellt:** Eine hier noch wartende private Fassung nähme der Server nie an. Sie wird zur Kopie,
  die Server-Fassung gilt sofort (Rückgabe `'server'`).
- **Beim Schreiben** (`saveContent`): Kam während des Tippens eine andere Fassung an, wird sie zur Kopie. Wurde die Notiz inzwischen
  gelöscht, landet der eigene Text in einer eigenen Notiz.
- **Keine Kopie**, wenn sich nur Häkchen oder „angeheftet“ unterscheiden, wenn die verlorene Fassung gelöscht war oder wenn man selbst
  gelöscht oder privat gestellt hat. Schreiben beide laufend weiter, wird eine unberührte Kopie fortgeschrieben statt vermehrt
  (`_meta`, getrennt nach eigener und fremder Fassung), aber nur, wenn alles Alte (Titel, jede Zeile, jede Zahl) darin noch vorkommt.
  Wer währenddessen Getipptes wieder löscht oder verbessert, bekommt deshalb mehrere Kopien. Das ist gewollt: lieber eine zu viel als
  ein stiller Textverlust.
- **Akzeptierte Grenzen:** Haken zwei Personen offline in derselben Notiz ab, zählen nur die Häkchen der neueren Fassung. Kommt genau
  zwischen Nachsehen und Hochladen (Millisekunden) eine ältere fremde Fassung oder eine Freigabe an, geht die ältere bzw. die eigene Fassung ohne Kopie verloren.
  In einer Kopie werden Titel über 170 Zeichen gekürzt und höchstens 10 Stichwörter behalten.

### 4g. Profil: Anordnung wird je Feld zusammengeführt (2026-12-23)
Im Profil ändert die App nur `settings.layout` (Anordnung der Startseite für Handy, iPad und PC getrennt, Seitenleiste), jedes Feld mit eigener Änderungszeit
in `layout.at`. Hat das andere Gerät inzwischen etwas geändert, das dieses nicht kennt, gilt je Feld die neuere Änderung,
alles Übrige (Name, Standard-Haushalt, andere Einstellungen) kommt vom Server (`mergeProfiles` in `shared/modules/layout.ts`,
über `onCollision`; `keepPending` lässt eine wartende Änderung bis zum Upload stehen). Damit kann auch ein Ersatzprofil, das ein
neues Gerät ohne Verbindung angelegt hat, das echte nicht überschreiben. `barKnown`/`sideKnown` werden dabei vereinigt.
Grenze: Blenden zwei Geräte innerhalb etwa einer
Minute verschiedene Kacheln aus, gilt die neuere Liste. Wie in 4f bleibt ein Fenster von einer Serveranfrage, in dem eine
der beiden Änderungen verloren gehen kann.

### 4b. Bekannte Grenze: Daten, die man nicht mehr sehen darf
Wird eine Zeile von `household` auf `private` gestellt oder verliert jemand die Mitgliedschaft
(ab Phase 7), liefert der Server diese Zeile dem anderen Gerät nicht mehr. Die alte lokale Kopie würde
stehen bleiben. Verlassene Haushalte räumt die App seit Phase 7a selbst auf (Abschnitt 4e). `household` → `private`
gibt es deshalb nicht direkt (ab `0016` Aufgaben, ab `0018` Notizen, ab `0020` Termine, ab `0021` Finanzen): Die App löscht die gemeinsame Zeile (`deleted_at` + `moved_to_private`, bleibt endgültig gelöscht) und legt eine
private Kopie mit neuer ID an. Schickt ein Gerät mit altem Stand trotzdem `private`, verwirft der Server den Inhalt.

**Schutz der wartenden Markierung (Phase 5a):** Solange die markierte Zeile noch in der Outbox liegt, überschreibt kein
Download sie, auch nicht mit einer neueren Fassung (`keepPending` in der Tabellen-Konfiguration, `applyServerRows`).
Beim Upload entscheidet dann die Datenbank (`tasks_guard`, `notes_guard`, `calendar_events_guard`): Privat stellen gewinnt immer.
**Einzelne Tage einer Terminserie** folgen immer ihrem Termin: Beim Privatstellen ziehen sie als Kopien mit um, beim Freigeben stellt die App
sie im selben Schritt auf `household`. Sonst verwirft der Server spätere Änderungen daran (`calendar_event_changes_guard`).
Akzeptierte Grenze: Wird jemand zum Gast, während so eine Markierung noch wartet, lehnt der Server sie ab; sie bleibt als
Sync-Fehler stehen, bis die Rolle wieder passt.
**Nur für Mitglieder (`membersOnly`, seit `0021`):** Finanzen gibt der Server Gästen nie heraus. Wird jemand zum Gast, löscht `purgeGuestData`
(`shared/household/purge.ts`) auf dem Gerät die Zeilen, wartende Änderungen und den Stand `<tabelle>@<haushalt>` dieser Tabellen, nur in diesem Haushalt.
Nachweis ist die eigene Mitgliedschaft mit Rolle `guest`, die nur der Server ändern kann. Es läuft vor und nach jedem Abgleich, auch nach einem gescheiterten.
Akzeptierte Grenze: Was in diesem Moment noch nicht hochgeladen war, ist weg (der Server nähme es von einem Gast ohnehin nicht an). Wieder Mitglied: lädt alles neu.
Offline merkt das Gerät den Rollenwechsel erst beim nächsten Abgleich.
**Konto je Anfrage:** Jede Anfrage für Datenzeilen (nicht Bilder, die prüft der Lauf nur zu Beginn) läuft mit dem Zugang des Kontos, dem die lokale Datenbank gehört
(`ownAccessToken` in `session.ts`). Ist in einem anderen Tab inzwischen ein anderes Konto angemeldet, bricht der Lauf ab,
bevor etwas gesendet wird.

## 5. Wann synchronisiert wird

- beim Öffnen der App und nach dem Login,
- wenn die Verbindung zurückkommt (`online`-Ereignis),
- wenn die App in den Vordergrund kommt (`visibilitychange`),
- kurz nach einer lokalen Änderung (gebündelt, ca. 2 Sekunden Verzögerung),
- alle 60 Sekunden, solange die App offen und sichtbar ist,
- manuell über den Sync-Knopf.

Auf Hintergrund-Sync des Browsers verlassen wir uns nicht.

## 6. Fehler und Wiederholung

- Wartezeit nach Fehlern wächst: 5 s, 10 s, 20 s … bis max. 5 Minuten. Ein manueller Sync ignoriert die Wartezeit.
- **Vorübergehende Fehler** (kein Netz, Zeitüberschreitung, Server 5xx, Projekt pausiert): still wiederholen,
  Sync-Symbol zeigt „wartet“.
- **Dauerhafte Fehler** (RLS verweigert, Daten ungültig): nach 5 Versuchen als Fehler sichtbar anzeigen,
  mit deutscher Meldung. Die Daten bleiben lokal erhalten und gehen nicht verloren.
- **Sitzung abgelaufen**: Sync pausiert, das Sync-Symbol zeigt „Sitzung abgelaufen“. Ein Klick darauf erneuert
  die Anmeldung; ist sie endgültig ungültig, meldet Supabase die Abmeldung und die App führt zur Anmeldeseite.
  Lokal geht nichts verloren.
- **Ungültige Zeilen vom Server** (zod-Prüfung schlägt fehl): werden übersprungen und in der Konsole
  gemeldet; der Download-Stand rückt trotzdem weiter (bewusst: eine kaputte Zeile darf den Abgleich nicht
  dauerhaft blockieren). Sie kommen wieder, sobald sie auf dem Server erneut geändert werden. Da Server und
  App dieselben Regeln haben, sollte das nur nach einem Fehler in einer Migration passieren.
- **Nachladen nach verlorenem Konflikt scheitert**: Der Upload gilt trotzdem als erledigt; der nächste normale
  Download holt die gewinnende Fassung.

## 7. Offline-Umfang je Modul

Die frühere Stufe `queued` (Finanzen, Verträge) wird seit 2026-12-23 nicht mehr gebraucht; den Typ gibt es im Code noch.

| Stufe | Module | Verhalten |
|---|---|---|
| `full` | alle Module, seit 2026-12-23 auch der Finanzplaner | lesen + schreiben offline |
| Dateien | Bilder | Metadaten wie oben; Dateien bei Bedarf laden; „offline verfügbar“ legt eine Kopie im Cache des Geräts ab |

## 7a. Bilder (seit Phase 3d, `src/shared/files/`)

Bilder laufen **neben** den Datenzeilen her, nicht durch die Outbox. Die Zeile (z. B. `items.image_path`) wird ganz
normal synchronisiert; die Datei hat eine eigene kleine Warteschlange. Bilder gibt es an `items`, `categories`, `recipes` (Ordner `rezepte`) und seit 4d an `storage_locations` (Gesamtbild, Ordner `vorrat`; dort wird `image_taken_at` im selben Schritt gesetzt bzw. geleert, Rückgängig stellt beides wieder her).

- **Lokale Tabellen** (seit `LOCAL_DB_VERSION` 4): `_files` (Pfad, Bilddaten, Typ, `upload` 1 = wartet auf
  Hochladen, Fehlversuche) und `_file_deletes` (Pfad, fällig ab `due_at`).
- **Neues Bild:** wird im Browser verkleinert (max. 800 px, WebP, in Safari JPEG), bekommt einen neuen Pfad
  `<haushalt>/einkauf/<uuid>.<endung>`, landet sofort in `_files` (also sofort sichtbar, auch offline) und danach
  wird `image_path` der Zeile gesetzt (Datei, Zeile und Vormerkung in **einer** Transaktion). Das alte Bild kommt in
  `_file_deletes`, fällig nach **7 Tagen**: viel länger als jede Rückgängig-Meldung (sonner hält sie im Hintergrund
  an) und lang genug, dass ein Gerät, das offline noch die alte Fassung der Zeile hat, vorher synchronisiert.
- **Rückgängig:** alter Pfad zurück in die Zeile, seine Löschung wird gestrichen; das neue Bild wird sofort zum
  Löschen vorgemerkt. War es noch nicht hochgeladen, wird es gar nicht erst hochgeladen. Ist das alte Bild schon
  gelöscht, ändert Rückgängig nichts und meldet das (die Zeile zeigt nie auf eine fehlende Datei).
- **Ablauf eines Laufs:** 1. Bilder hochladen, 2. Datenzeilen (`engine.sync()`), 3. Bilder löschen. So findet ein
  anderes Gerät die Datei meist schon, wenn die Zeile ankommt, und der Server kennt beim Löschen den neuen Stand. Hochladen ohne Überschreiben; „gibt es schon“
  zählt als Erfolg (Antwort ging verloren). Offline oder abgelaufene Anmeldung → Lauf stoppt ohne Fehlversuch;
  andere Fehler → Wartezeit wie bei Zeilen (Abschnitt 6).
- **Löschen:** fällige Einträge in `_file_deletes` werden nur ausgeführt, wenn
  1. keine Bild-Zeile dieses Geräts mehr in der Outbox wartet (sonst wäre der Server-Stand veraltet),
  2. **keine** lokale Zeile mehr auf den Pfad zeigt (z. B. zeigt nach einem Umbenennen der neue Artikel auf dasselbe Foto),
  3. auf dem Server keine Zeile (auch keine gelöschte) mehr darauf zeigt (ein anderes Gerät hat das Bild zurückgebracht).
  Sonst wird die Vormerkung gestrichen und die Datei bleibt. Erst dann Server und lokale Kopie weg.
- **Aufnahmen und Zeichnungen in Notizen (Block D):** gehen denselben Weg wie Notizfotos, auch privater Ordner, Sicherung und Löschen. Aufnahmen (`.m4a`, `.webm`) werden nie von selbst geladen, erst beim ersten
  Abspielen (`useImage(path, true)`), danach liegen sie in `_files`. Die Adresse zum Abspielen bleibt gleich, wenn nur der Vermerk „hochgeladen“ dazukommt.
- **Farbe der Notiz:** reist in der Zeile mit. Haben zwei gleichzeitig nur die Farbe geändert, gilt die neuere ohne „andere Fassung“. Kennt eine lokale Zeile von vor dem Update `color` noch gar nicht (`undefined`),
  übernimmt `copies.ts` die vom Server, statt sie zu leeren.
- **Anzeigen:** fehlt ein Bild auf dem Gerät, wird es beim ersten Anzeigen geladen und in `_files` behalten
  (offline weiter sichtbar). Fehlt es auch auf dem Server (Zeile kam vor der Datei), neuer Versuch nach 60 s.
- **Anzeige „wartet“:** Sync-Symbol zählt Zeilen + wartende Bilder; Einstellungen → Daten & Export zeigt
  „x Bilder warten auf das Hochladen“. Beim Abmelden zählen wartende Bilder mit (Warnung, Abschnitt 8).
- **Bekannte Grenzen (akzeptiert):** HEIC-Fotos kann Firefox nicht öffnen (Meldung erscheint), und in seltenen Fällen bleibt eine Datei auf dem Server liegen, die keine Zeile mehr nutzt
  (z. B. die App wird vor Ablauf der 7 Tage nie wieder geöffnet, oder eine gelöschte Zeile zeigt noch darauf).
  Bleibt ein Gerät länger als 7 Tage offline und bringt dann eine alte Fassung mit dem gelöschten Bild zurück,
  zeigt der Artikel kein Bild (Ersatzsymbol), bis jemand ein neues wählt.
  Weitere Dateileichen (bewusst hingenommen): Nach einem Umbenennen zeigt der alte, zusammengeführte Artikel weiter
  auf das Foto; bekommt der neue Artikel später ein anderes Foto, bleibt das alte auf dem Server. Und solange eine
  Bild-Zeile wegen eines bleibenden Fehlers in der Outbox hängt, löscht dieses Gerät keine Bilder.

### Fotos eines gelöschten Haushalts (`shared/household/cleanHousehold.ts`)
Vor dem Löschen merkt sich das Gerät die Haushalts-ID (`_meta`, Schlüssel `households:clean`). Nach jedem erfolgreichen Abgleich ruft es die Serverfunktion
`homebase-clean-household` auf; klappt das nicht, frühestens nach 10 Minuten wieder, höchstens 30 Tage lang. Lehnt der Server ab, wird die ID vergessen.
Was weg darf, prüft allein der Server. Haushalte, die vor dieser Fassung gelöscht wurden, sind nirgends vorgemerkt; ihre Fotos räumt `0030` auf.
Grenze: Wird die App danach nie wieder geöffnet, bleiben die Fotos liegen, bis `0030` sie nach 90 Tagen aufräumt.

### Aufräumen verwaister Dateien auf dem Server (`0030`, `homebase-clean-files`)
Fängt auf, was die Geräte liegen lassen. Sonntags um 3:17 Uhr (UTC) führt `clean_files_tick` die Merkliste `homebase_private.orphan_files` nach, nach 90 Tagen mit Vermerk löscht die Serverfunktion.
Verwaist ist eine Datei, wenn es ihren Haushalt nicht mehr gibt, wenn sie im privaten Ordner einer ausgeschiedenen Person liegt oder wenn kein Eintrag sie nennt (gelöschte Einträge zählen als Verweis, gelöschte Notizen nicht).
**Neue Spalte oder neuer Text mit Dateipfaden: unbedingt auch in `orphan_files_now` ergänzen, sonst gelten diese Dateien als verwaist.** Ein neuer Ordner ist so lange ausgenommen, bis `storage_household` oder `note_file_household` ihn kennt.
Grenzen: Geprüft wird wöchentlich; war eine Datei nur zwischen zwei Läufen wieder in Gebrauch, läuft ihre Frist weiter. Bleibt ein Gerät länger als 90 Tage offline, kann ein Foto fehlen, das nur sein alter Stand noch nennt. Speicher und Datenbank haben keine gemeinsame Transaktion:
Wird eine seit 90 Tagen verwaiste Datei genau in den Sekunden des Löschens wieder gebraucht (nur bei Notizen möglich, sie behalten Dateinamen), ist sie weg; das Gerät behält seine Kopie.

### Fotos in Notizen (Phase 5e, `notes/data/photos.ts`, `photoText.ts`)
Dieselbe Warteschlange, aber der Verweis steht im Text: `![Foto](datei:<pfad>)`, allein auf einer Zeile, längste Seite 1600 px.
- **Ordner:** gemeinsame Notizen `<haushalt>/notizen/`, private `<haushalt>/privat/<person>/`. Bei **jedem** Speichern kopiert
  `housePhotos` Fotos aus einem anderen Ordner dorthin, wo sie hingehören (Umstellen, Einfügen aus einer anderen Notiz, „andere Fassung“),
  in derselben Transaktion wie die Notiz. Der Dateiname bleibt gleich, damit zählt es nicht als anderer Text.
- **Umstellen** geht nur, wenn alle Fotos auf dem Gerät sind (`loadPhotos` lädt sie vorher); sonst kommt eine Meldung. Ein Foto, das noch
  nicht hochgeladen war und jetzt privat ist, wird zurückgehalten (`held`): Es kommt gar nicht erst in den gemeinsamen Ordner.
- **Aufräumen:** Ein neues Foto ist zum Löschen vorgemerkt, bis eine Notiz damit gespeichert wird. Entfernte Fotos, Fotos gelöschter Notizen und
  die alten nach dem Umstellen sind nach 7 Tagen fällig. Gesucht wird der Pfad im Text aller **nicht gelöschten** Notizen, erst lokal, dann
  auf dem Server (`textColumns`). Anders als bei den anderen Bildern zählen gelöschte Zeilen nicht: Eine privat gestellte Notiz
  behält ihren Text als gelöschte Zeile.
- **Andere Fassung:** Die Fotos wandern mit in die private Kopie; die gemeinsamen werden vorgemerkt, wenn die gültige Fassung sie nicht nennt
  (auch ein noch wartendes wird dann erst hochgeladen und nach 7 Tagen entfernt).
- **Kopien** (`copied`) werden beim Löschen auch dann vom Server entfernt, wenn sie hier noch auf das Hochladen warten: Von früher kann dort
  schon eine liegen. Wird ein Foto genau während des Löschens wieder gebraucht, bleibt es auf dem Gerät und wird neu hochgeladen.
- **Vorbereitung:** „Fertig“, Umstellen und Löschen warten, bis gewählte Fotos im Text stehen. Wer mit der Zurück-Taste geht, findet das
  Foto am Ende der Notiz.
- **Grenzen (akzeptiert):** Hat das Gerät ein Foto nie geladen, wenn eine „andere Fassung“ entsteht, zeigt diese weiter auf das gemeinsame Foto.
  Löscht jemand anderes es dort, fehlt es nach 7 Tagen auch in der Kopie. Private Fotos verlassener Haushalte räumt `0030` nach 90 Tagen auf.

## 8. Abmelden

Vor dem Abmelden prüft die App die Outbox. Ist sie leer, wird die lokale Datenbank dieses Kontos gelöscht.
Ist sie nicht leer, warnt die App: „Es gibt X nicht übertragene Änderungen.“ Dann kann man zuerst
synchronisieren oder trotzdem abmelden.

**Wann lokale Daten gelöscht werden (Regel des Nutzers, 2026-12-22, `shared/auth/deviceCleanup.ts`):** nur
1. bei bewusstem Abmelden (oder „Daten auf diesem Gerät löschen“ mit Rückfrage),
2. wenn der Server bestätigt, dass das Konto gelöscht ist (`user_not_found`, gefragt beim Start und beim Zurückkehren
   in die App; dann auch nicht Übertragenes, es kann nirgends mehr ankommen),
3. wenn der Server bestätigt, dass der Zugriff auf einen Haushalt beendet ist (nur dieser Haushalt, Abschnitt 4e).

**Abgelaufene oder ungültige Sitzung löscht nie etwas.** Die App merkt sich das Konto (`homebase.lastUser`), bleibt mit
den lokalen Daten voll benutzbar (`AuthState.expired`) und bittet um eine neue Anmeldung, sobald Internet da ist.
Bis dahin ruht der Abgleich (`shared/sync/session.ts`: ohne gültige Sitzung keine Anfrage, weil supabase-js sonst still
als „nicht angemeldet“ fragt); Änderungen warten in der Outbox. Meldet sich ein anderes Konto an, bleiben die Daten
des ersten liegen (`homebase.leftover`), und die Anmeldeseite bietet das Löschen an.

- Bewusstes Abmelden merkt das Konto vorher vor (`homebase.wipe`). Wird die App dabei geschlossen, holt der nächste
  Start das Löschen nach.
- **Grenze:** Ist die Sitzung schon abgelaufen (etwa 1 Stunde nach der letzten Nutzung), kann der Server die Löschung
  des Kontos nicht mehr bestätigen. Dann bleiben die Daten auf diesem Gerät, bis sie dort jemand löscht.

## 9. Realtime als Anstoß (Phase 7d, umgesetzt mit `0013_realtime`)

Realtime ist **kein zweiter Datenweg**, nur ein zusätzlicher Auslöser für den normalen Sync-Lauf.

- **Server:** Nach jedem INSERT/UPDATE-Befehl auf einer Haushalts-Tabelle (`households`, `household_members`,
  Einkauf, Vorrat) sendet ein Trigger je betroffenem Haushalt **eine** Broadcast-Nachricht auf den privaten Kanal
  `homebase:household:<id>`, Event `changed`, Inhalt nur `{t: Tabelle, s: session_id des Absenders}` (+ zufällige
  Nachrichten-ID). Keine Zeilendaten. Hören dürfen nur aktive Mitglieder (Regel auf `realtime.messages` über
  `homebase_private.can_listen`), senden darf kein Client.
- **App** (`src/shared/sync/realtime.ts`, eingebunden im `DataProvider`):
  - ein Kanal je Haushalt aus den eigenen aktiven Mitgliedschaften; nach jedem Sync-Lauf abgeglichen
    (beigetreten → Kanal auf, entfernt/gelöscht → Kanal zu);
  - Signal → nach ca. **1 s** (gebündelt) ein normaler Sync-Lauf; läuft gerade einer, hängt die Engine einen an;
  - eigenes Echo (`s` = eigene `session_id` aus dem Zugangs-Token) wird übersprungen. Andere Geräte desselben
    Kontos haben eine andere Sitzung und werden angestoßen. Mehrere Tabs im selben Browser teilen eine Sitzung
    und stoßen sich gegenseitig **nicht** an (dort hilft der 60-s-Takt bzw. das Sichtbarwerden);
  - App im Hintergrund → alle Kanäle zu; wieder sichtbar → Kanäle auf (und der Scheduler synct ohnehin).
- **Ohne Realtime** (Verbindung weg, Dienst gestört) bleibt alles wie vorher: Sync beim Öffnen, bei `online`,
  2 s nach eigenen Änderungen und alle 60 s.
- Ein Upload per Upsert kann zwei Signale auslösen (INSERT- und UPDATE-Trigger); die App bündelt sie.
- **Toter Kanal** (vom Server geschlossen, z. B. abgelaufenes Token nach dem Ruhezustand): wird beim nächsten
  Abgleich nach einem Sync-Lauf neu geöffnet.
- **Akzeptierte Grenzen:** (1) Ein entferntes Mitglied hört mit einem manipulierten Programm noch bis zum nächsten
  Kanal-Beitritt bzw. zur Token-Erneuerung (ca. 1 Stunde) mit; es sieht dabei nur Tabellenname, Zeitpunkt und
  session_id, keine Inhalte. (2) Mitglieder sehen die session_id der anderen (kein Zugangsschlüssel, nur eine
  Geräte-Kennung). (3) Ein neuer Beitritt erreicht ein zweites Gerät desselben Kontos erst über den 60-s-Takt
  (dessen Kanal zum neuen Haushalt ist noch nicht offen).
- **Finanzen (ab `0021`):** Signal nur in Haushalten ohne Gäste, sonst wüssten Gäste, wann sich etwas ändert; dann gilt der 60-Sekunden-Takt.
- **Spätere Tabellen mit `visibility = 'private'`:** private Zeilen dürfen kein Signal an den Haushalt senden
  (sonst sähe man, *wann* jemand etwas Privates ändert). Regelt die jeweilige Migration.

## 10. Automatische Tests (Phase 1)

Getestet wird gegen eine **nachgebaute Server-Seite im Speicher**, die dieselben Regeln wie der Trigger
anwendet (LWW, `server_updated_at`), plus `fake-indexeddb` für Dexie.

| Test | Erwartung |
|---|---|
| offline anlegen, dann online | Zeile ist auf dem Server, Outbox leer |
| Konflikt zwischen zwei Geräten (ältere Änderung wird zuletzt hochgeladen) | neuere Änderung gewinnt auf beiden Geräten, Konflikt ist protokolliert |
| Konflikt beim Download (eigene wartende Änderung ist älter) | Server-Fassung übernommen, Konflikt protokolliert |
| viele Zeilen mit gleichem `server_updated_at` über eine Seitengrenze | keine Zeile fehlt |
| offline löschen | `deleted_at` kommt auf dem Server und beim zweiten Gerät an |
| doppeltes Senden | keine Duplikate, gleiches Ergebnis |
| Abbruch mitten im Sync (Upload und Download) | nichts geht verloren, nächster Lauf macht es fertig |
| Änderung während eines laufenden Uploads | neuere Fassung bleibt in der Outbox und wird nachgeschickt |
| bekannte Artikel offline auf zwei Geräten | gleiche ID, kein Doppeleintrag (**Phase 3**, kommt mit der Tabelle) |
| alter Upload nach neuerem | Server behält die neuere Fassung |
| Erststart: Haushalt, Mitgliedschaft, Profil und erste Daten in einem Lauf | richtige Reihenfolge, keine Fehler |
| offline neue Kategorie, neuer Artikel, Liste und Eintrag (sogar „falsch herum“ angelegt), Server prüft Fremdschlüssel | Upload in der Reihenfolge Kategorien → Artikel → Listen → Einträge, alles kommt an |
| Elternzeile (Kategorie) scheitert vorübergehend | Artikel und Eintrag warten ohne Fehlversuch, der nächste Lauf lädt alles hoch |
| Aufgabe privat gestellt, Upload scheitert, jemand anderes hat sie neuer geändert | Markierung überlebt den Download, Aufgabe ist danach für alle gelöscht, Neues steht nur in der privaten Kopie (`tasks/data/tasks.test.ts`) |
| zwei Geräte haken offline dieselbe Fälligkeit ab | genau ein Erledigt-Eintrag |
| Gerät mit altem Stand ändert nur die Notiz einer abgehakten „reihum“-Aufgabe | Termin und Person werden überall gleich weitergezählt (`effectiveDue`) |
| zwei Geräte legen offline die Kategorie-Vorlagen an | feste IDs, ein Satz; Gelöschtes kommt nicht zurück |
| dieselbe Notiz auf zwei Geräten geändert | neuere Fassung gilt, die andere bleibt als private Notiz; keine weitere Kopie bei späteren Läufen (`notes/data/notes.test.ts`) |
| Kontowechsel in einem anderen Tab mitten im Lauf | keine Anfrage unter dem falschen Konto |
| falsche Reihenfolge in der Registrierung | wird beim Start erkannt (Fehler), geprüft auch für die echten App-Tabellen (`src/app/modules.test.ts`) |

Grenze (5b): Eine App-Fassung von vor 5b zählt „ab Erledigung“ im festen Rhythmus und „reihum“ nicht weiter; dort gewählte
Wochentage fallen bei solchen Aufgaben weg. Nach dem Aktualisieren der App stimmt es wieder.
Wird ein Termin von Hand vor einen schon erledigten gelegt, kann reihum dieselbe Person zweimal hintereinander dran sein.

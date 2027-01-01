# Datenbank

Stand: Phase 3b. **Angewendet:** `0001_grundlagen`, `0002_fundament` (Schemas, Rollen-Typ, Sync-Trigger,
Tabellen `households`, `household_members`, `profiles` mit RLS), `0003_ids_schuetzen` (`id` unveränderlich,
feste ID auch für die eigene Mitgliedschaft), `0004_einkauf` (Kategorien, Geschäfte, bekannte Artikel, Listen,
Einträge; Abschnitt 5), `0005_einkauf_reihenfolge` (Reihenfolge und Umbenennen bei Artikeln, Abschnitt 5). Die übrigen Modul-Tabellen in Abschnitt 5 sind noch Konzept.
Jede Änderung kommt als nummerierte Datei nach `supabase/migrations/` und wird **erst nach Rückfrage** angewendet.

Supabase-Projekt: `meine-apps` (Ref `wjaefsxhantlwhcxauwh`, Region eu-west-1, Postgres 17, Free Plan).

---

## 1. Schemas

| Schema | Inhalt | Über API erreichbar? |
|---|---|---|
| `homebase` | alle Tabellen der App | **ja**: muss in Supabase unter *Project Settings → Data API → Exposed schemas* eingetragen werden |
| `homebase_private` | Hilfsfunktionen für Rechte und Trigger | **nein**, absichtlich nicht freigegeben |
| `public` | bleibt für HOMEBASE leer (gehört später ggf. anderen Apps) | ja (Standard) |

Rechte: `usage` auf Schema `homebase` für `authenticated` (nicht für `anon`), Tabellenrechte nur
`select, insert, update` für `authenticated`. Kein `delete` (Löschen = `deleted_at` setzen).

### Befund aus Phase 0: automatische RLS
Das Projekt hat einen Event-Trigger `ensure_rls`, der mit der Funktion `public.rls_auto_enable()`
RLS bei neuen Tabellen einschaltet. **Er wirkt nur auf das Schema `public`**, nicht auf `homebase`.
Deshalb schaltet jede HOMEBASE-Migration RLS **ausdrücklich** ein (`alter table … enable row level security`).

Advisor-Warnung (Phase 0): `public.rls_auto_enable()` ist als SECURITY-DEFINER-Funktion für `anon`
und `authenticated` ausführbar. **Behebung in der ersten Migration (Phase 1)**, vom Nutzer freigegeben:
```sql
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
```
Der Event-Trigger läuft danach weiter (er wird vom System ausgelöst, nicht über die API).

---

## 2. Standardmuster für synchronisierte Tabellen

Jede Datentabelle hat diese Spalten:

| Spalte | Typ | Bedeutung |
|---|---|---|
| `id` | `uuid` PK | wird im Browser erzeugt (`crypto.randomUUID()`) |
| `household_id` | `uuid` not null → `households.id` | zu welchem Haushalt der Datensatz gehört |
| `created_by` | `uuid` not null → `auth.users.id`, Default `auth.uid()` | wer ihn angelegt hat |
| `created_at` | `timestamptz` not null | Zeitpunkt der Anlage (Geräteuhr) |
| `updated_at` | `timestamptz` not null | letzte Änderung (Geräteuhr). Grundlage für „last write wins“ |
| `deleted_at` | `timestamptz` null | Soft Delete: gesetzt = gelöscht |
| `server_updated_at` | `timestamptz` not null | **vom Server** gesetzt. Grundlage für „Änderungen seit dem letzten Sync“ |
| `visibility` | `text` `'private' \| 'household'` | nur bei Tabellen mit persönlichem Inhalt |

`server_updated_at` ist die einzige Ergänzung zu den Pflichtspalten aus dem Auftrag. Sie ist nötig, damit
Geräte mit falsch gehender Uhr keine Änderungen verpassen (siehe `SYNC.md`).

**Ein gemeinsamer Trigger** `homebase_private.sync_before_write()` für alle Tabellen:
1. setzt `server_updated_at = clock_timestamp()`,
2. behält bei Änderungen immer die alten Werte von `household_id`, `created_by` und `created_at`
   (sie lassen sich nachträglich nicht verändern),
3. **last write wins**: Ist das eingehende `updated_at` älter als das gespeicherte, wird die Änderung
   verworfen (Trigger gibt `NULL` zurück, der Datensatz bleibt, wie er ist). Es gibt keine Fehlermeldung.
   Die Zeile fehlt aber in der Rückgabe des Upserts. Daran erkennt das Gerät, dass seine Fassung verloren
   hat, und protokolliert den Konflikt (siehe `SYNC.md`).

4. **kürzt** `updated_at` auf höchstens einen Tag in der Zukunft (seit `0024_absichern`). Gekürzt statt abgelehnt, damit ein Gerät mit falscher Uhr
   weiter abgleichen kann; die App übernimmt die gekürzte Zeit.

`created_by` hat den Default `auth.uid()` und wird vom Gerät nie hochgeladen (Begründung in `SYNC.md` 4a).

**Ausnahmen vom Standardmuster:**
- `households` hat keine Spalte `household_id` (der Haushalt *ist* der Haushalt).
- `profiles` hat weder `household_id` noch `created_by` noch `deleted_at`, **mit Absicht**:
  - Ein Profil gehört genau einem Nutzer, seine `id` *ist* die Nutzer-ID. Ein `created_by` wäre doppelt.
  - Es gehört zu keinem Haushalt (ein Nutzer kann ab Phase 7 in mehreren Haushalten sein).
  - Es wird nie per Soft Delete gelöscht, sondern verschwindet nur mit dem Konto (`on delete cascade`).
    Die App ruft für `profiles` deshalb nie `softDeleteRow` auf.
- Beide Tabellen **werden über die Sync-Engine abgeglichen**. Die Engine verlangt nur `id`, `updated_at` und
  `server_updated_at`; alles andere ist je Tabelle eingestellt (`src/shared/household/tables.ts`):
  - `scope: 'user'`: Beim Download filtert nicht die App nach `household_id`, sondern der Server über RLS
    (man bekommt nur das eigene Profil bzw. die eigenen Haushalte).
  - `created_by` wird ohnehin nie hochgeladen; fehlt die Spalte, ändert das nichts.
  - Der gemeinsame Trigger bekommt je Tabelle die Liste ihrer unveränderlichen Spalten als Argument
    (`profiles`: nur `created_at`). Es gibt also keine eigene Trigger-Variante, nur andere Argumente.
  - Getestet in `src/shared/sync/engine.test.ts` („Erststart …“, „zweites Gerät …“).
- Punkt 2 (unveränderliche Spalten) gilt nicht für Aufrufe mit Server-Rechten (`auth.role() = 'service_role'`).
  Das braucht nur die Edge Function „Konto löschen“, um `created_by` umzuschreiben (Abschnitt 7).

Indizes je Tabelle: `(household_id, server_updated_at)` für den Sync-Download, dazu je Fremdschlüssel einer.

**Abweichungen bei der Umsetzung (Phase 1b):**
- Der Trigger ist **eine** Funktion; die unveränderlichen Spalten bekommt er je Tabelle als Argumente.
- Auch die eigene Eigentümer-Mitgliedschaft hat eine feste ID (UUID v5), damit zwei gleichzeitig startende
  Geräte keine doppelten Mitgliedschaften erzeugen. Seit `0003` prüft die Anlege-Regel diese ID
  (`homebase_private.personal_membership_id()`), und der Trigger hält `id` bei jeder Änderung fest.
- Die automatisch angelegten Startdaten (Haushalt, Mitgliedschaft, Profil) haben `updated_at = 2000-01-01`.
  So überschreibt ein neues Gerät nie eine echte, spätere Änderung (z. B. einen umbenannten Haushalt).
- Die feste Haushalts-ID berechnet `homebase_private.personal_household_id()`; derselbe Namensraum steht in
  `src/shared/household/ids.ts` (getestet gegen den Wert aus der Datenbank).

---

## 3. Fundament-Tabellen (Phase 1)

### `homebase.profiles`
Ein Eintrag je Nutzer.
| Spalte | Typ | Bemerkung |
|---|---|---|
| `id` | uuid PK → `auth.users.id` (on delete cascade) | |
| `display_name` | text | |
| `default_household_id` | uuid → households | Haushalt, der nach dem Login geöffnet wird |
| `settings` | jsonb | `layout` = eigene Anordnung von Startseite und Seitenleiste (ARCHITEKTUR.md Abschnitt 4), höchstens 64 KB (`0024`) |
| `created_at`, `updated_at`, `server_updated_at` | timestamptz | |

### `homebase.households`
| Spalte | Typ |
|---|---|
| `id` | uuid PK |
| `name` | text (z. B. „Mein Haushalt“) |
| `created_by`, `created_at`, `updated_at`, `deleted_at`, `server_updated_at` | wie Standard |

### `homebase.household_members`
| Spalte | Typ | Bemerkung |
|---|---|---|
| `id` | uuid PK | |
| `household_id` | uuid → households (cascade) | |
| `user_id` | uuid → auth.users (cascade) | |
| `role` | `homebase.household_role` = `'owner' \| 'member' \| 'guest'` | Eigentümer, Mitglied, Gast/Nur lesen |
| Standardspalten | | eindeutig: `(household_id, user_id)` |

### Automatischer Haushalt beim ersten Login
**Kein** Trigger auf `auth.users`: Diese Nutzertabelle teilen sich alle Apps im Projekt „meine-apps“.
Ein Trigger würde auch für Nutzer künftiger anderer Apps HOMEBASE-Haushalte anlegen.

Stattdessen legt **die App** beim ersten HOMEBASE-Login an, falls noch nichts da ist:
1. Profil mit `id = eigene Nutzer-ID`,
2. Haushalt „Mein Haushalt“ mit **fester ID** = UUID v5 aus der Nutzer-ID (+ „personal“),
3. Mitgliedschaft mit Rolle `owner`, ebenfalls mit fester ID.

Das läuft über den normalen Sync-Weg (Upsert). Wegen der festen IDs ist es harmlos, wenn zwei Geräte
das gleichzeitig tun: Es entsteht trotzdem nur ein Haushalt. Die App merkt sich den Haushalt lokal,
danach geht alles auch offline.

Dafür nötige Policies (zusätzlich zur Vorlage):
- `households` anlegen: `created_by = auth.uid()` **und** `id = uuid_generate_v5(<fester Namensraum>, auth.uid()::text || ':personal')`
  (Erweiterung `uuid-ossp` ist im Projekt vorhanden). So kann niemand die Haushalts-ID eines anderen
  Nutzers vorab belegen (beim Ändern schützt das ab Migration `0003`: `id` ist unveränderlich).
  Weitere Haushalte entstehen seit `0011` nur über `homebase.create_household` (siehe unten).
- `household_members` anlegen: nur für sich selbst (`user_id = auth.uid()`), nur Rolle `owner`, und nur
  in einem Haushalt, den man selbst angelegt hat (`homebase_private.is_household_creator(household_id)`).
  So kann sich niemand selbst in fremde Haushalte eintragen. Andere Mitglieder kommen erst in Phase 7
  über Einladungen dazu.
- `profiles` anlegen/ändern: nur `id = auth.uid()`.

### Mehrere Haushalte (Phase 7a, **angewendet** mit `0011_haushalte`)
Rechte ändern sich nur über geprüfte Funktionen (Arbeit in `homebase_private`, `security definer`; in `homebase`
nur dünne Aufrufer mit `security invoker`, damit der Advisor nicht warnt). Fehler kommen als kurze Schlüssel
(`not_owner`, `personal_household`, `invalid_id`, `invalid_name`, `id_taken`, `too_many_households`).
- `create_household(p_id, p_name)`: legt Haushalt + Eigentümer-Mitgliedschaft in einem Schritt an. `p_id` kommt aus
  dem Browser (wiederholbar ohne Doppelte), muss eine **UUID v4** sein (feste persönliche IDs sind v5). Höchstens
  20 weitere Haushalte je Konto.
- `rename_household(p_id, p_name)`: nur Eigentümer. Der persönliche Haushalt wird weiter über die Sync-Engine umbenannt.
- `delete_household(p_id)`: nur Eigentümer, nie der persönliche (`is_personal_household`). Soft Delete von Haushalt und
  allen Mitgliedschaften; `profiles.default_household_id` wird geleert. Inhalte bleiben auf dem Server, aber
  unsichtbar (per SQL wiederherstellbar, seit `0023` ohne Fotos).
- Regeln: `households` lesen nur als Mitglied (ohne Mitgliedschaft nur der eigene persönliche); direkt ändern nur
  der eigene persönliche Haushalt als Eigentümer und nie `deleted_at` setzen. `household_members` direkt ändern
  nur die eigene persönliche Eigentümer-Mitgliedschaft (erneutes Hochladen). Rechte-Test 131/131.
- App: lädt Haushalte/Mitgliedschaften außer den persönlichen nie über den normalen Upload (`docs/SYNC.md` 4e).

### Einladungen und Rollen (Phase 7b/7c, **angewendet** mit `0012_einladungen`)
- `household_members.display_name` (1–50 Zeichen): So sehen die anderen jemanden. E-Mail-Adressen anderer sind nie lesbar.
- `homebase.household_invitations`: nur Eigentümer, nie für den persönlichen Haushalt, Rolle `member` oder `guest`,
  gültig 1/7/30 Tage, einmalig, zurückziehbar, höchstens 20 offene je Haushalt. Der Code (12 Zeichen) entsteht auf dem
  Server, wird einmal angezeigt; gespeichert ist nur sein SHA-256-Hash (Spalte nicht lesbar).
- Annehmen: angemeldet `homebase.accept_invitation(code, name)`; neues Konto über die Edge Function `homebase-join`
  (`supabase/functions/homebase-join`), die mit dem Service-Role-Schlüssel `check_invitation` und danach
  `join_with_invitation` aufruft (beide nur für `service_role`). Ohne E-Mail-Bestätigung, E-Mail zweimal eingeben.
- Fehlversuche (`homebase_private.invitation_attempts`, ohne API-Zugriff, nach 1 Tag gelöscht): je Nutzer bzw. je
  IP-Hash (HMAC mit Secret `HOMEBASE_JOIN_IP_SECRET`) 5 Fehlversuche in 15 Min.; über die Edge Function zusätzlich
  10 Versuche je Stunde und IP und 100 Fehlversuche je Stunde insgesamt. Vergebene E-Mail zählt als Fehlversuch.
  Zählende Funktionen melden Fehler als `{"error": …}`, weil eine Ausnahme den gezählten Versuch zurücknähme.
- Verwalten: Rolle ändern und entfernen nur Eigentümer, austreten und eigenen Namen ändern jeder. Immer mindestens
  ein Eigentümer; der persönliche Haushalt bleibt privat. Die eigene feste Mitgliedschafts-ID darf nur im
  persönlichen Haushalt angelegt werden (Lücke aus 0003 geschlossen).
- Seit `0024_absichern`: Wird jemand entfernt, tritt aus oder ist nicht mehr Eigentümer, zieht ein Trigger auf `household_members` alle offenen Einladungen
  zurück, die diese Person für diesen Haushalt erstellt hat.

### Realtime-Signale (Phase 7d, **angewendet** mit `0013_realtime`)
- Statement-Trigger `realtime_insert`/`realtime_update` (Übergangstabelle) auf `households`, `household_members`,
  `categories`, `stores`, `items`, `shopping_lists`, `shopping_list_entries`, `shopping_priorities`,
  `storage_locations`, `pantry_stock`, `pantry_minimums`: je Befehl und Haushalt eine Nachricht über
  `homebase_private.send_household_signal` → `realtime.send` (privater Broadcast-Kanal `homebase:household:<id>`,
  Inhalt nur Tabelle + session_id). Fehler beim Senden fängt `realtime.send` ab; Speichern klappt immer.
- Regel „homebase: Mitglieder empfangen Signale ihres Haushalts“ auf `realtime.messages` (nur SELECT, nur
  `authenticated`, nur Kanäle `homebase:household:<uuid>` über `homebase_private.can_listen`). Keine INSERT-Regel:
  Clients können nichts senden. Andere Apps im Projekt sind unberührt. Keine Tabelle in der Publikation.
- Neue Haushalts-Tabellen bekommen dieselben zwei Trigger (eigene Migration); private Zeilen senden kein Signal.
- **`0014_realtime_absichern`** (angewendet): drei *restrictive* Regeln auf `realtime.messages`, nur für Kanäle mit
  dem Präfix `homebase:` (geprüft werden Kanal der Verbindung und Kanal der Nachricht). Lesen nur als Mitglied
  (`authenticated`), nie ohne Anmeldung (`anon`), Senden über die API nie. So bleiben die homebase-Kanäle dicht,
  selbst wenn eine andere App im Projekt später weit offene Regeln anlegt. Die Trigger senden als `postgres`
  (umgeht RLS), deshalb laufen die Signale weiter.

---

## 4. Berechtigungsmodell

### Rollen
| Rolle | Lesen | Anlegen/Ändern/Löschen (soft) | Haushalt verwalten, einladen |
|---|---|---|---|
| Eigentümer (`owner`) | ✔ | ✔ | ✔ |
| Mitglied (`member`) | ✔ | ✔ | ✘ |
| Gast/Nur lesen (`guest`) | ✔ (nur `household`-Daten, ab `0021` keine Finanzen) | ✘ | ✘ |

### Sichtbarkeit
- `visibility = 'household'`: alle Mitglieder des Haushalts sehen es (je nach Rolle bearbeiten).
- `visibility = 'private'`: **nur** `created_by` sieht und bearbeitet es, egal welche Rolle andere haben.
- Standard: `household` für Einkauf, Vorrat, Aufgaben, Kalender, Rezepte, Notizen.
  `private` für den Finanzplaner (Vorgabe Sicherheit).
- Wunsch des Nutzers (2026-12-13): gemeinsamer Familienhaushalt **plus** eigener Bereich je Person (eigener Haushalt
  und/oder private Einträge). Jeder Modul-Plan legt ab Phase 3 fest, was gemeinsam und was privat ist, siehe
  `VISION.md` Abschnitt 1a.

### Zentrale Funktionen (Schema `homebase_private`, `security definer`, `set search_path = ''`, stabil)
```sql
homebase_private.is_household_member(hid uuid) returns boolean  -- irgendeine Rolle
homebase_private.can_write(hid uuid)            returns boolean  -- owner oder member
homebase_private.is_household_owner(hid uuid)   returns boolean  -- owner
homebase_private.is_household_creator(hid uuid) returns boolean  -- households.created_by = auth.uid()
```
Die ersten drei lesen `household_members` für `auth.uid()` und ignorieren Mitgliedschaften mit `deleted_at`.
`is_household_creator` liest `households`.
Sie werden in Policies als `(select homebase_private.can_write(household_id))` aufgerufen.
Der Zusatz `select` lässt Postgres das Ergebnis zwischenspeichern, das ist schneller.

### RLS-Vorlage für jede Datentabelle
```sql
alter table homebase.<t> enable row level security;

create policy "<t>: lesen" on homebase.<t> for select to authenticated
  using ( (select homebase_private.is_household_member(household_id))
          and (visibility = 'household' or created_by = (select auth.uid())) );

create policy "<t>: anlegen" on homebase.<t> for insert to authenticated
  with check ( (select homebase_private.can_write(household_id))
               and created_by = (select auth.uid()) );

create policy "<t>: ändern" on homebase.<t> for update to authenticated
  using      ( (select homebase_private.can_write(household_id))
               and (visibility = 'household' or created_by = (select auth.uid())) )
  with check ( (select homebase_private.can_write(household_id))
               and (visibility = 'household' or created_by = (select auth.uid())) );
-- keine delete-Policy: Löschen = deleted_at setzen
```
Tabellen ohne `visibility` lassen den Teil `visibility = … or …` weg.
Ausnahmen werden in diesem Dokument je Tabelle begründet.

Fundament-Policies:
- `households`: lesen = Mitglied (oder selbst angelegt, damit das erste Anlegen funktioniert); ändern = Eigentümer
  **oder Ersteller** (das erste Anlegen per Upsert braucht das, bevor die Mitgliedschaft existiert); anlegen siehe Abschnitt 3.
- `household_members`: lesen = Mitglied desselben Haushalts; anlegen siehe Abschnitt 3; weitere Mitglieder/Rollen ändern = Eigentümer (ab Phase 7).
- `profiles`: lesen/ändern nur der eigene Eintrag (später zusätzlich: Anzeigename von Mitgliedern lesen).

**Vormerkung für Phase 7 (gemeinsame Haushalte):**
- Die App lädt per **Upsert** hoch (`insert … on conflict do update`). Postgres prüft dabei auch die
  **Anlege-Regel**, selbst wenn am Ende nur geändert wird. Die heutigen Anlege-Regeln passen nur zum eigenen
  Haushalt. Zwei Fälle scheitern deshalb später: ein Eigentümer, der den Haushalt nicht selbst angelegt hat,
  benennt ihn um; ein Eigentümer ändert die Rolle eines anderen Mitglieds. Lösung in Phase 7: Anlege-Regeln
  erweitern oder solche Änderungen über eine eigene Datenbank-Funktion statt über den Sync.
- Wird der Ersteller aus einem gemeinsamen Haushalt entfernt, darf er ihn über „oder Ersteller“ weiter lesen
  und ändern. Die Regeln für `households` müssen dann auf „Mitglied/Eigentümer“ allein umgestellt werden.

**Tests für Rechte** (umgesetzt in Phase 1b): `supabase/tests/rechte.sql`, ein einfaches SQL-Skript statt pgTAP
(keine zusätzliche Erweiterung nötig). Es legt zwei Testnutzer an, prüft 42 Regeln und nimmt am Ende mit
`rollback` alles zurück. Ausführen: Inhalt im **SQL Editor** einfügen → Run; Ergebnis „Alle 42 Rechte-Tests
bestanden“, sonst bricht es mit „FEHLER: <Nummer> …“ ab. Geprüft: fremder Nutzer sieht/ändert nichts, keine
fremde Haushalts-ID belegbar, niemand trägt sich in fremde Haushalte ein, last write wins, unveränderliche
Spalten (auch `id`), feste ID der Mitgliedschaft, kein echtes Löschen, kein Zugriff ohne Anmeldung, und der
Upsert mit Rückgabe, so wie die App hochlädt (älter = leere Rückgabe = Konflikt verloren). Seit `0004` (Prüfungen
29–42): Einkaufsdaten nur im eigenen Haushalt, feste Artikel-ID (kein Duplikat), `name_key` und `household_id`
unveränderlich, Menge > 0, keine Verweise in fremde Haushalte, Upsert und last write wins für Einträge.
Seit `0005` (Prüfungen 43–48): Umzug bleibt bestehen gegen veraltete Offline-Fassungen und ältere App-Versionen, bewusstes Wiederbeleben mit bekanntem `merged_at` geht, kein Umzug auf sich selbst oder in einen fremden Haushalt.
Seit `0006` (Prüfungen 49–56): Prioritäten anlegen und zuweisen, Geschäft am Artikel merken, nur feste Farben,
kein echtes Löschen, fremder Nutzer sieht/legt keine Prioritäten an, kein Verweis auf Priorität oder Geschäft aus einem
anderen Haushalt, ohne Anmeldung kein Lesen, fremde Priorität nicht änderbar (57–59, ergänzt nach der Prüfung).
Seit `0007` (Prüfungen 60–73): Bild am Artikel/an der Kategorie nur mit einem Pfad im eigenen Haushalt und in der
festen Form (`<haushalt>/einkauf/<uuid>.webp|jpg|png`, falsche Form wird abgelehnt), Hochladen/Lesen/Löschen im
Bucket nur im eigenen Haushalt, fremder Nutzer sieht und löscht keine Bilder, kein Überschreiben (keine
Update-Policy), ohne Anmeldung keine Bilder (72), Bucket privat, seit `0026` mit 5 MB und 5 Dateiarten (73).
Seit `0008` (Prüfungen 74–85): Lagerort und Posten anlegen, Menge 0 und Datum vor 2000 werden abgelehnt, kein
echtes Löschen, fremder Nutzer sieht/schreibt/ändert nichts im Vorrat, Fremdschlüssel auf fremde Artikel/Lagerorte
scheitern, ein Posten wechselt nie den Haushalt, ohne Anmeldung kein Lesen (85).
Seit `0009` (Prüfungen 86–97): Mindestbestand anlegen, Menge 0 oder leer wird abgelehnt, kein echtes Löschen,
fremder Nutzer sieht/schreibt/ändert nichts, Fremdschlüssel auf fremde Artikel/Listen scheitern, ohne Anmeldung kein Lesen (97).
Seit `0011`/`0012` (bis 166): mehrere Haushalte, Einladungen, Rollen, Gast kann nicht schreiben, Fehlversuche.
Seit `0013` (167–179): je Befehl und Haushalt genau ein Signal ohne Zeilendaten, auch für Ändern/Löschen und
Mitglieder; nur Mitglieder dürfen den Kanal hören, entfernte und fremde nicht; Clients können nicht senden; ohne
Anmeldung nichts. (Die Sende-Funktion wird im Test durch einen Mitschreiber ersetzt, weil die Tagesablagen von
`realtime.messages` erst der Realtime-Dienst anlegt; das echte Ankommen prüft der Browser-Test.)
Seit `0014` (180–185): die drei Zusatzregeln bestehen; mit absichtlich weit offenen Regeln einer „fremden App“
(nur im Probelauf) liest ein fremdes Konto trotzdem nichts und niemand sendet in homebase-Kanäle; Mitglieder lesen
weiter; andere Kanäle bleiben frei; ohne Anmeldung nichts.
Seit `0015` (bis 200): Konto löschen. Seit `0016` (201–225): „privat bleibt privat“ bei Aufgaben und Erledigt-Einträgen, privat
stellen (endgültig, nur durch die anlegende Person), Regeln der Felder, keine Signale für Privates, Konto löschen mit Privatem.
Seit `0017` (226–244): Kategorien, „ab Erledigung“, reihum. Seit `0018` (245–263): Notizen.
Seit `0019` (264–277): Notizfotos (Gast, Fremde, fremder privater Ordner, Löschliste).
Seit `0020` (278–303): Kalender (Probelauf 2026-12-24: 303/303 grün).
Seit `0021` (304–323): Finanzplaner, dabei „Gäste sehen nichts“ (Probelauf 2026-12-24: 323/323 grün).
`0022` (324–349, angewendet 2026-12-25): Zwei-Faktor-Anmeldung, dazu Einladen und Konto löschen mit Zwei-Faktor. Probelauf 2026-12-25: 349/349 grün;
dabei verglichen: Funktionen behalten Eigenschaften und Rechte, Notfall-SQL `supabase/notfall/0022_zuruecksetzen.sql` stellt den alten Stand genau her.
`0023` (350–387): Rezepte, Zutaten, Essensplan, Fotos beim Haushalt-Löschen. Probelauf 2026-12-25: 387/387 grün, danach angewendet.
`0024` (388–400): Einladungen Ausgeschiedener, Änderungszeit, Größe der Einstellungen. Zeiten aus der Zukunft laufen im Skript über `pg_temp.z`. Probelauf 2026-12-28: 400/400 grün, danach angewendet.
`0025` (401–419): Wochendienst. Probelauf 2026-12-30 in einem Durchgang, 419/419 grün; angewendet am 2026-12-30.
`0026` (420–444): Farben und Aufnahmen in Notizen. Probelauf 2026-12-30 in einem Durchgang, **444/444** grün, am selben Tag angewendet; Notfall-SQL komplett geprobt, alter Stand exakt wiederhergestellt.
`0027` (445–464): Video-Link und Rezept-Import. Probelauf 2026-12-31 in einem Durchgang, **464/464** grün, am selben Tag angewendet; Notfall-SQL komplett geprobt.
Nach jeder neuen Migration das Skript erweitern und erneut ausführen.

### Advisors (Stand Phase 6a, nach `0020_kalender`: keine neuen Befundarten)
- Sicherheit: keine Befunde zur Datenbank außer INFO „RLS ohne Policy“ auf `homebase_private.invitation_attempts`
  (gewollt: kein Zugriff über die API, nur die Funktionen schreiben dort).
- **Bewusst akzeptiert:** „Leaked Password Protection Disabled“. Supabase kann Passwörter ablehnen, die aus
  Datenlecks bekannt sind (HaveIBeenPwned). Der Schalter ist im **Free Plan gesperrt** (vom Nutzer geprüft,
  2026-12-13). Ausgleich: mindestens 10 Zeichen, offene Registrierung gesperrt. Bei einem Wechsel auf einen
  bezahlten Plan einschalten (*Authentication → Sign In / Providers → Email*).
- Performance: nur „Unused Index“ (Info, 13× nach 0020) für Sync- und Fremdschlüssel-Indizes. Bleiben bewusst: Sie werden gebraucht,
  sobald es Daten gibt, und ohne sie meldet der Advisor fehlende Fremdschlüssel-Indizes.

---

## 5. Grobe Skizze aller Module

Alle Tabellen folgen dem Standardmuster (Abschnitt 2). Gezeigt sind nur die **zusätzlichen** Spalten.
Die Skizze ist ein Entwurf: Details werden in der jeweiligen Phase festgelegt und erst dann angelegt.

### Gemeinsam: bekannte Artikel, Kategorien, Geschäfte (Phase 3a, **angewendet** mit `0004_einkauf`)
| Tabelle | Zusätzliche Spalten |
|---|---|
| `items` (bekannte Artikel, gemeinsam für Einkauf, später Vorrat und Rezepte) | `name` (Anzeigename), `name_key` (klein geschrieben, ohne doppelte Leerzeichen; **unveränderlich**), `category_id`, `default_quantity numeric`, `default_unit`, `is_favorite bool`, `use_count int`, `last_used_at`. **ID = UUID v5 aus `household_id` + `':item:'` + `name_key`**, die Datenbank prüft das (`items_feste_id`) → keine Doppeleinträge, auch offline nicht. Wird ein gelöschter Artikel wieder eingegeben, wird er wiederhergestellt (`deleted_at = null`). Seit `0005`: `sort_order int` (leer = nach Namen; **eine Reihenfolge für den ganzen Haushalt**), `merged_into uuid` + `merged_at` (Umbenennen, siehe unten). `use_count`/`last_used_at` dienen nur der Reihenfolge der Vorschläge; geht bei gleichzeitigen Änderungen auf zwei Geräten einmal ein Zähler verloren, ist das hinnehmbar. Seit `0007`: `image_path` (Foto, Abschnitt 6; beim Umbenennen wandert es mit). |
| `categories` | `name`, `sort_order`, `icon`. Nur für Artikel (Finanzen bekommen in Phase 9 eine eigene Tabelle). Vorbelegt in Supermarkt-Reihenfolge, mit festen IDs (UUID v5 aus Haushalt + Schlüssel), damit zwei Geräte sie nicht doppelt anlegen. Seit `0007`: `image_path` (eigenes Bild statt Symbol, Abschnitt 6) |
| `stores` (Geschäfte) | `name`, `sort_order`. Oberfläche seit 3c (`?ansicht=geschaefte`). Löschen = `deleted_at`; Einträge und Artikel, die darauf zeigen, gelten dann als „ohne Geschäft“ (nichts wird umgeschrieben, Rückgängig stellt alles wieder her) |

Seit `0006`: `items.default_store_id` (Geschäft, das sich der Artikel merkt; zusammengesetzter Fremdschlüssel
`items_default_store_fk`). Ein neuer Eintrag übernimmt es, solange das Geschäft nicht gelöscht ist; wer im Eintrag
das Geschäft ändert, ändert es auch am Artikel. „Artikel vergessen“ (3c) = `deleted_at` + Favorit aus; Einträge
bleiben, erneutes Eintippen belebt den Artikel wieder.

### Einkauf (Phase 3a, **angewendet** mit `0004_einkauf`)
| Tabelle | Zusätzliche Spalten |
|---|---|
| `shopping_lists` | `name`, `sort_order`. **Keine** `visibility`: Privat = eigener Haushalt (entschieden 2026-12-13, `VISION.md` 1a) |
| `shopping_list_entries` | `list_id`, `item_id`, `quantity numeric` (> 0), `unit`, `note`, `category_id` (Kopie vom Artikel, änderbar), `store_id`, `checked_at`, `checked_by`. Reihenfolge ergibt sich aus Kategorie (`categories.sort_order`) und Artikel (`items.sort_order`, dann Name), deshalb kein eigenes `sort_order`. „Einkauf abschließen“ setzt `deleted_at` |

| `shopping_priorities` (seit `0006`) | `name` (1–30), `sort_order`, `color` (nur `rot, orange, gelb, gruen, blau, lila, grau` → Design-Tokens `--prio-*`), `icon`. Drei Vorlagen mit festen IDs (UUID v5 aus Haushalt + `:priority:` + Schlüssel): Dringend, Normal, Optional. „Normal“ ist nicht löschbar. Wichtigkeit ergibt sich aus der Reihenfolge: vor „Normal“ = fällt auf, danach = weniger wichtig |

`shopping_list_entries.priority_id` (seit `0006`, Fremdschlüssel `entries_priority_fk`): leer = „Normal“, damit
ältere App-Versionen weiterarbeiten. Gehört zum Eintrag, nicht zum Artikel (Dringlichkeit hängt von der Situation ab).
Eine gelöschte oder unbekannte Priorität gilt in der App als „Normal“ (nichts verwaist, nichts wird umgeschrieben).

**Verweise bleiben im selben Haushalt:** Alle Fremdschlüssel der Einkaufstabellen sind zusammengesetzt
(`(household_id, list_id)` → `shopping_lists (household_id, id)` usw.). Die Datenbank lehnt damit jeden Verweis
auf eine Zeile aus einem anderen Haushalt ab (Rechte-Test 40/41). Dafür hat jede Eltern-Tabelle `unique (household_id, id)`.
Die Sync-Engine lädt Eltern vor Kindern hoch (`references` in der Sync-Registrierung, `SYNC.md` Abschnitt 3).

**Umbenennen = Umzug (`0005`, entschieden 2026-12-13).** `name_key` bleibt unveränderlich, weil die ID daraus
berechnet wird. Ändert sich nur Groß-/Kleinschreibung (gleicher `name_key`), wird nur `name` geändert. Sonst
zieht der Artikel auf den Artikel mit dem neuen Namen um: Ziel wird angelegt oder wiederbelebt (erbt Kategorie,
Favorit, Reihenfolge, Zähler), der alte bekommt `merged_into` = Ziel, `merged_at` und `deleted_at`.
Einträge hängt jedes Gerät selbst um (`repairMergedEntries`, `SYNC.md` 4c). Regeln in der Datenbank:
- Trigger `items_zusammenfuehren` (`homebase_private.items_merge_guard`): Eine Fassung mit **anderem**
  `merged_at` als der Server kann einen Umzug nicht rückgängig machen (z. B. ein Offline-Gerät, das den Umzug
  nicht kennt, oder eine ältere App-Version). Nur wer den Umzug kennt (gleiches `merged_at`), darf wiederbeleben.
- Umgezogen ⇒ gelöscht (`items_merged_ist_geloescht`), nicht auf sich selbst (`items_merged_nicht_selbst`),
  Ziel im selben Haushalt (zusammengesetzter Fremdschlüssel, `deferrable`).
- **Künftige Module mit `item_id`** (Vorrat, Rezepte) brauchen dieselbe Reparatur ihrer Zeilen.
- Bekannte Grenze (vom Nutzer akzeptiert): Ändert ein Offline-Gerät Kategorie oder Favorit am **alten** Artikel,
  während ein anderes umbenennt, geht diese Einstellung verloren. Die Einträge selbst bleiben erhalten.

Einheiten: feste Liste im Code (Stück, g, kg, ml, l, Packung, Dose, Flasche, Bund …), keine Tabelle.

### Vorrat (Phase 4, Migrationen `0008_vorrat`, `0009_vorrat_mindestbestand` und `0010_vorrat_extras`, **angewendet**)
| Tabelle | Zusätzliche Spalten |
|---|---|
| `storage_locations` | `name`, `sort_order`, `icon`. Vorlagen (Kühlschrank, Gefrierschrank, Vorratsschrank, Keller) mit festen IDs aus der App (UUID v5 aus Haushalt + `:location:` + Schlüssel) |
| `pantry_stock` | **Posten** (ein Kauf = eine Zeile): `item_id` (gemeinsame Tabelle `items`), `location_id` (leer = ohne Lagerort), `quantity` (leer = „vorhanden“, sonst > 0), `unit`, `expires_on date`, `note`. „Aufgebraucht“ = `deleted_at` |
| `pantry_minimums` (seit 4b) | Mindestbestand je Artikel (eigene Tabelle, damit er sich nicht mit Änderungen am Artikel überschreibt): `item_id`, `quantity` (> 0), `unit` (leer = Stück), `target_list_id` (leer oder gelöscht = erste Liste). **Feste ID** aus der App (UUID v5 aus Haushalt + `:minimum:` + Artikel-ID), deshalb bewusst **kein** `unique (household_id, item_id)`: Entfernen = `deleted_at`, erneutes Setzen belebt dieselbe Zeile. Verweist auf `shopping_lists` → wird nach dem Einkauf hochgeladen |

Gemeinsam im Haushalt, keine `visibility`. Verweise über zusammengesetzte Fremdschlüssel im selben Haushalt.
Mindestbestand (4b) rechnet g↔kg und ml↔l um, andere Einheiten zählen nur bei gleicher Einheit. Seit 2026-12-20 kommt
nach jeder eigenen Änderung, die am Unterschreiten etwas ändert, die fehlende Menge (alle Einheiten) auf die Ziel-Liste.
Beim Umbenennen eines Artikels ziehen Posten (und Mindestbestand) mit um, wie Einkaufseinträge.
Seit 4d (`0010_vorrat_extras`): `storage_locations.image_path` (Gesamtbild, Ordner `vorrat`) und `image_taken_at`
(nur mit Bild, 2000–2200); `pantry_stock.outcome` (`aufgebraucht`/`weggeworfen`, leer solange im Vorrat) und
`stored_on date` („Im Vorrat seit“/„Eingefroren am“); `items.shelf_life_days` (1–3650, Vorschlag fürs Ablaufdatum).

### Aufgaben und Putzplan (`0016_aufgaben` und `0017_aufgaben_kategorien_putzplan`, beide angewendet am 2026-12-22)
| Tabelle | Zusätzliche Spalten |
|---|---|
| `tasks` | `title`, `notes`, `due_on`, `due_time`, `recurrence` (einfache Regel, s. u.), `assigned_to` (Mitgliedschaft, leer = niemand; bei `private` immer leer), `visibility`, `moved_to_private` |
| `task_completions` | `task_id`, `due_on`, `completed_at`, `completed_by` (Mitgliedschaft), seit `0017` `assigned_to` (wer bei „reihum“ eingeteilt war). Sichtbar ist, wessen Aufgabe man sehen darf |
| `task_categories` (`0017`) | `name`, `icon`, `color`, `sort_order`, `cleaning_area` (gehört zum Putzplan). Immer gemeinsam: Alle im Haushalt sehen die Namen |

Seit `0017` hat `tasks` außerdem `category_id` (höchstens eine), `repeat_mode` (`after_done` = Abstand zählt ab dem Abhaken, leer = fester
Rhythmus) und `rotation` (Mitgliedschaften in Reihenfolge, mindestens 2, nur gemeinsam und wiederkehrend). `tasks_guard` bringt Unpassendes
selbst in Ordnung, statt den Upload abzulehnen: ohne Wiederholung kein Modus und keine Runde, bei „ab Erledigung“ keine festen Tage,
bei privaten Aufgaben keine Runde. Beim Einspringen zählt der Termin für die eingeteilte Person, danach ist die nächste dran.

**Wochendienst (`0025_wochendienst`, angewendet am 2026-12-30):** `cleaning_duty` mit genau einer Zeile je Haushalt (`id` = `household_id`): `active`,
`members uuid[]` (1–50 Mitgliedschaften in Reihenfolge), `starts_on` (ein Montag). `cleaning_duty_guard` lässt nur Mitgliedschaften des eigenen Haushalts stehen. Lesen dürfen alle im Haushalt,
anlegen und ändern alle außer Gästen, löschen niemand. `delete_account` übergibt die Zeile wie andere gemeinsame. Rückweg: `supabase/notfall/0025_zuruecksetzen.sql`.

Gemeinsam → privat: Die App löscht die gemeinsame Zeile mit `moved_to_private = true` und legt eine private Kopie mit
neuer ID an. Der Server (`tasks_guard`) hält die markierte Zeile endgültig gelöscht, unabhängig von Reihenfolge und Zeit
der Uploads (die App darf eine wartende Markierung dafür beim Download nie überschreiben). Privat stellen darf nur,
wer die Aufgabe angelegt hat; das prüft auch der Server. Nur bei **normalem** Löschen gilt weiter „neuere Fassung gewinnt“: Eine spätere Offline-Änderung holt die
Aufgabe zurück (wie bei allen anderen Tabellen).
Hakt jemand eine inzwischen gemeinsame Aufgabe an einem Gerät ab, das sie noch für privat hält, sehen alle den Haken
(nur wer und wann, kein Text).

### Notizen (`0018_notizen`, angewendet am 2026-12-22)
Seit `0026_notizen_farbe_aufnahmen` gibt es `color`: leer, einer von sechs Namen oder `#rrggbb` in Kleinbuchstaben (`notes_farbe_gueltig`). Eine privat gestellte Notiz verliert auf dem Server auch die Farbe.
Rückweg: `supabase/notfall/0026_zuruecksetzen.sql` (Farben gehen dabei verloren).
| Tabelle | Zusätzliche Spalten |
|---|---|
| `notes` | `title` (1–200 Zeichen), `body_md` (Markdown, höchstens 50.000), `tags text[]` (höchstens 10 zu je 30; der Server entfernt Leere und Doppelte), `pinned` (gilt für alle, die die Notiz sehen), `visibility`, `moved_to_private` |

Die Vorgabe der Datenbank für `visibility` ist `household`. **Die App schickt immer einen Wert mit** und setzt Neues auf `private`
(Wunsch vom 2026-12-22), außer im persönlichen Haushalt: Den sieht ohnehin niemand sonst. Privat stellen ist ein Umzug wie bei den
Aufgaben (`notes_guard`), nur durch die Person, die die Notiz angelegt hat.
Fotos (`0019_notizen_fotos`, angewendet am 2026-12-23) stehen als Verweis in `body_md`, ohne eigene Tabelle (Abschnitt 6).

### Benachrichtigungen (`0028_push`, angewendet am 2027-01-01)
- `homebase.push_settings`: eine Zeile je Konto (`daily_on`, `daily_time` bis 22:00 deutsche Zeit, `muted_kinds`, `muted_households`), RLS nur die eigene, keine Zeile = Vorgaben. Keine Haushaltsdaten, deshalb nicht im Abgleich.
- `homebase_private.push_devices` (Adresse je Sitzung, verschwindet mit ihr), `push_sent` (Überblick je Tag nur einmal), `push_tickets` (Einmal-Karten des Zeitgebers, nur Prüfsumme): für niemanden lesbar.
- `push_read` liest mit den Rechten der Person, nicht des Servers. Der geheime Schlüssel liegt im Tresor (`homebase_push_vapid`), nie auslesen oder zeigen.
- Erweiterungen `pg_cron` (Aufgabe `homebase-push`, alle 5 Minuten) und `pg_net`. Rückweg: `supabase/notfall/0028_zuruecksetzen.sql`.
- Rechte-Test bis **518/518**, Probelauf 2027-01-01; alles Vorhandene vorher und nachher gleich. Advisors ohne neue Befundarten: Leaked Password, INFO „RLS ohne Policy“ (invitation_attempts und die drei Push-Tabellen, gewollt), 8× Unused Index.

### Erinnerungen, Neues, Ruhezeit (`0029_push_erinnerungen`, angewendet am 2027-01-01)
- `calendar_events.reminder_minutes` (leer, 0, 10, 60 oder 1440) und an `push_settings` `news_on`, `quiet_on`, `quiet_from`, `quiet_to` (Ruhezeit, gleiche Zeiten = keine). Vorhandene Zeilen behalten alles, neue Spalten haben Vorgaben.
- Zwei gesperrte Merkzettel in `homebase_private`: `push_news` (wer soll wovon erfahren, nur Nummern) und `push_reminded` (welche Erinnerung schon ging).
- Trigger an `tasks`, `calendar_events`, `calendar_event_changes`, `household_members`. Sie fangen jeden Fehler ab: Gespeichert wird immer, notfalls fällt nur die Meldung aus.
- Reihenfolge beim Anwenden: erst `0029`, dann die Serverfunktion, dann die App. Die bisherige Serverfunktion läuft mit `0029` weiter; die neue braucht `0029`, und die neue App kann ohne `0029` keine Termine hochladen.
- Rückweg: `supabase/notfall/0029_zuruecksetzen.sql`, vorher Serverfunktion und App auf den Stand von Schritt 1 (`00afee0`) zurück.
- Rechte-Test bis **589/589**, Probelauf 2027-01-01; alles Vorhandene vorher und nachher gleich. Advisors: neu nur INFO „No Primary Key“ an `push_news` (kleiner Merkzettel mit eindeutiger Regel, bewusst so).

### Kalender (Phase 6)
> `0020_kalender` ist seit 2026-12-24 **angewendet** (Rechte-Test 303/303 im Probelauf).

| Tabelle | Zusätzliche Spalten |
|---|---|
| `calendar_events` | `title`, `starts_on`, `start_time` (leer = ganztägig), `ends_on`, `end_time`, `location`, `notes`, `color`, `recurrence`, `participants uuid[]` (Mitgliedschaften), `visibility`, `moved_to_private` |
| `calendar_event_changes` | ein einzelner Tag einer Serie: `event_id`, `original_on`, `cancelled` oder der vollständige Termin für diesen Tag, `visibility` (folgt dem Termin) |

Tag und Uhrzeit ohne Zeitzonen. Schutz von „Nur für mich“ wie bei den Notizen (`calendar_events_guard`); einzelne Tage folgen immer ihrem
Termin (`calendar_event_changes_guard`). `households.holiday_region` = Bundesland für die Feiertage (leer = keine), geändert über
`homebase.set_holiday_region` (nur Eigentümer), im persönlichen Haushalt über die Sync-Engine.

Fälligkeiten anderer Module (Aufgaben, Rechnungen, Ablaufdaten) werden **nicht kopiert**, sondern über
deren `api.ts` gelesen und im Kalender eingeblendet.

**Wiederholungen** (Aufgaben, Kalender, Verträge) als einfache Regel im Text, angelehnt an iCal-RRULE,
nur eine Teilmenge: `FREQ=DAILY|WEEKLY|MONTHLY|YEARLY`, `INTERVAL`, `BYDAY` (bei WEEKLY), `BYMONTHDAY` (bei MONTHLY/YEARLY), `UNTIL`,
genau in dieser Reihenfolge (die Datenbank prüft sie).
Berechnung mit date-fns, mit Tests.

### Rezepte und Essensplan (Phase 8)
| Tabelle | Zusätzliche Spalten |
|---|---|
| `recipes` | `title`, `servings` (dafür gelten die Mengen), `minutes`, `instructions` (eine Zeile = ein Schritt), `source_url`, `video_url` (seit `0027`), `tags text[]`, `image_path` |
| `recipe_ingredients` | `recipe_id`, `item_id` (bekannter Artikel), `quantity` (leer = „etwas“), `unit` (auch EL, Prise), `note`, `section`, `sort_order` |
| `meal_plan_entries` | `planned_on` und `slot` (beide leer = vorgemerkt ohne Tag), `recipe_id` oder `title`, `servings`, `listed_at` (Einkauf erledigt), `cooked_at` |

- Alles gemeinsam im Haushalt, ohne `visibility`. Gäste lesen mit. `items.is_staple` = „Haben wir immer da“ (leer = nein).
- **Rezept von einem Link** (`0027`): Die Serverfunktion `homebase-import-recipe` prüft Anmeldung und zweiten Faktor; die Datenbank prüft das Schreibrecht der übergebenen Person und zählt vor dem
  Abruf (20 je Stunde, 60 je Tag). Beides ist nur für den Server aufrufbar. Rückweg: `supabase/notfall/0027_zuruecksetzen.sql` (Video-Links gehen dabei verloren).
- Fotos liegen unter `<haushalt>/rezepte/<uuid>.<endung>`.
- **Verwaiste Dateien (`0030`):** gesperrte Merkliste `homebase_private.orphan_files` (`name`, `since`), Funktionen `orphan_files_now`, `clean_files_tick` (beide nur in der Datenbank) und `clean_files_begin` (nur Serverfunktion, mit Einmal-Karte aus
  `push_tickets`), Zeitplan `homebase-clean-files` sonntags. Regeln in SYNC.md 7a. Rückweg: `supabase/notfall/0030_zuruecksetzen.sql`.
- **Haushalt löschen entfernt auch die Fotos** (alle Ordner): Die App ruft nach `delete_household` die Serverfunktion `homebase-clean-household` auf.
  Welche Dateien weg dürfen, sagt nur `household_deletion_files`: allein für Haushalte, die schon gelöscht sind, und nur für Personen, die beim Löschen
  Eigentümer waren. Wer fragt, kommt nur aus dem geprüften Token; mit zweitem Faktor muss die Sitzung `aal2` sein. Nie rückwirkend. Folge: Ein gelöschter Haushalt lässt sich per SQL weiter zurückholen, aber **ohne Fotos**.
  Bekannte Grenze: Vorgemerkt ist das Aufräumen nur auf dem Gerät, das gelöscht hat. Meldet man sich dort ab, bevor es klappt, bleiben die Fotos liegen.

### Finanzplaner (Phase 9, `0021_finanzen`, angewendet 2026-12-24)
| Tabelle | Zusätzliche Spalten |
|---|---|
| `finance_entries` | `kind` (`'income' \| 'expense' \| 'budget'`), `title`, `category` (freier Text), `steps jsonb`, `once_on`, `ends_on`, `cancel_by`, `notes`, `visibility` (Vorgabe `private`), `moved_to_private` |

- `steps` = Stufen „gilt ab“: `{"from":"2026-01-01","cents":1399,"every":1,"due":"2026-01-27"}`, aufsteigend, geprüft von `valid_finance_steps`.
- **Ausnahme von der RLS-Vorlage:** Auch das Lesen verlangt `can_write`. Gäste bekommen keine einzige Zeile, auch keine eigenen privaten von früher.
- Realtime-Signal nur für Gemeinsames und nur in Haushalten ohne Gäste, weil Gäste denselben Kanal hören. Sonst reicht der 60-Sekunden-Takt.
- Wird ein Eintrag privat gestellt, leert der Server den gemeinsamen Rest (Notizen und Termine behalten dort ihren Inhalt).

> **Überholt seit 2026-12-23:** Die folgenden zwei Entwürfe (Verträge und Rechnungen, Dokumente) gelten nicht mehr, siehe `VISION.md` 6.3.

### Verträge und Rechnungen (Phase 9), Standard `private`
| Tabelle | Zusätzliche Spalten |
|---|---|
| `contracts` | `name`, `provider`, `starts_on`, `ends_on`, `min_term_months`, `notice_period` (z. B. `'P3M'`), `cost_cents`, `cost_interval`, `auto_renew_months`, `notes`, `visibility` |
| `bills` | `title`, `contract_id`, `amount_cents`, `due_on`, `paid_on`, `visibility` |

### Dokumente (Phase 10), Standard `private`
| `documents` | `title`, `category_id`, `storage_path`, `mime_type`, `size_bytes`, `linked_table`, `linked_id`, `visibility` |

Die „offline verfügbar“-Markierung ist eine rein lokale Einstellung je Gerät (nur in Dexie, nicht synchronisiert).

---

## 6. Storage (seit Phase 3d, **angewendet** mit `0007_bilder`)

- Ein privater Bucket `homebase-files`, Pfad: `<household_id>/<modul>/<datei-id>.<endung>`.
  Heute `einkauf` (Artikelfotos, Kategorie-Bilder) und seit 0010 `vorrat` (Gesamtbild je Lagerort).
- Pfad-Prüfung: `homebase_private.storage_household(name)` liefert die Haushalts-ID nur, wenn der ganze Pfad die
  feste Form hat (`<uuid>/(einkauf|vorrat)/<uuid>.webp|jpg|png`), sonst `null` → kein Zugriff.
- Policies auf `storage.objects` (alle `to authenticated`, nur Bucket `homebase-files`): **lesen** als Mitglied
  (`is_household_member`), **hochladen** und **löschen** mit Schreibrecht (`can_write`). **Kein Update**: eine Datei
  wird nie überschrieben; ein neues Bild bekommt eine neue Datei-ID.
- Spalten `items.image_path` und `categories.image_path` (leer = kein Bild bzw. Symbol). Prüfregel
  `…_bild_im_eigenen_haushalt`: der Pfad muss zum Haushalt der Zeile gehören (`coalesce(…, false)`, damit ein
  falsch geformter Pfad nicht durchrutscht).
- Bucket-Limits: seit `0026` max. **5 MB** je Datei, erlaubte Typen: WebP, JPEG, PNG, dazu `audio/mp4` und `audio/webm` (nur in den Ordnern der Notizen, siehe `note_file_household`). Bilder bleiben bei 2 MB: Die einschränkende Regel „homebase-files: Bilder bis 2 MB (zusätzlich)“ prüft nach dem Hochladen die echte Größe und lässt keine Upload-Links zu. Bilder werden vorher im Browser auf
  max. **800 px** verkleinert (WebP, in Safari JPEG) und sind meist nur 5–80 KB groß.
- Free Plan: insgesamt 1 GB Speicher, deshalb sparsam. Ersetzte/entfernte Bilder löscht die App nach
  7 Tagen selbst, wenn keine Zeile mehr darauf zeigt (`docs/SYNC.md` Abschnitt 7a).
- **Notizfotos (`0019_notizen_fotos`, angewendet am 2026-12-23):** `<haushalt>/notizen/<uuid>.<endung>` wie die anderen Bilder;
  `<haushalt>/privat/<person>/<uuid>.<endung>` liest, schreibt und löscht nur diese Person, solange sie Mitglied ist (schreiben nicht
  als Gast). Drei eigene Regeln, Pfad-Prüfung in `homebase_private.note_file_household` und `note_file_owner`. Längste Seite 1600 px,
  geschätzt 200–400 KB. Einstellungen → Daten & Export zeigt „Fotos belegen … MB“ (`storageUsage`, alle Bilder, die man sehen darf).

---

## 7. Konto löschen (Phase 7e, `0015_konto_loeschen`, angewendet am 2026-12-21, Rechte-Test 200/200 grün)

Die App ruft die Serverfunktion `homebase-delete-account` auf. Sie prüft Anmeldung, Passwort und, wenn für das Konto ein zweiter
Faktor bestätigt ist, immer auch den Code der Authenticator-App (`code_required`/`wrong_code`; ist der Stand der Faktoren nicht
lesbar, wird nicht gelöscht). Erst danach löscht sie die Fotos der
Haushalte, die verschwinden, und danach mit `homebase.delete_account` Daten und Konto in **einer** Transaktion.

| Haushalt | Was passiert |
|---|---|
| in jedem Haushalt: eigene private Notizfotos (seit `0019`) | werden mit gelöscht (`account_deletion_files`) |
| persönlich, oder kein anderes aktives Mitglied | endgültig weg samt Einträgen und Fotos |
| gemeinsam, es gibt einen weiteren Eigentümer | bleibt mit allen Einträgen und Fotos; `created_by` geht an den dienstältesten Eigentümer |
| gemeinsam, das Konto ist einziger Eigentümer | gesperrt (`last_owner`): erst jemanden zum Eigentümer machen oder den Haushalt löschen |

- **Ehemaliges Mitglied:** Die Mitgliedschaft bleibt mit `user_id = null`, ohne Namen, mit `deleted_at` und
  `account_deleted_at`. So erfahren die Geräte der anderen davon. Die App zeigt „Ehemaliges Mitglied“.
- **Frühere Mitglieder** eines gelöschten Haushalts behalten ihre beendete Mitgliedschaft (Nachweis fürs Aufräumen,
  SYNC.md 4e). Der Haushalt bleibt dafür als leerer Platzhalter „Gelöschter Haushalt“ stehen.
- **Abbruch:** Das Konto besteht weiter, ein neuer Versuch ist möglich. Nur Fotos können dann schon weg sein.
- **Akzeptierte Grenze:** Nimmt jemand genau während des Löschens eine offene Einladung an, bleibt der Haushalt, seine
  Fotos können aber fehlen.
- **Neue Haushalts-Tabelle?** Sie muss in die Liste in `homebase_private.delete_account` (und in `pg_temp.abdruck` im
  Rechte-Test). Private Zeilen (`visibility`) dort **löschen, nicht übergeben**. Fehlt sie, schlägt das Löschen sichtbar fehl:
  `created_by → auth.users` hat bewusst kein `cascade`.
- **App:** Einstellungen → Konto → „Konto löschen“ (`settings/components/DeleteAccountDialog.tsx`, Logik in
  `shared/household/deleteAccount.ts`): Übersicht → Passwort → übertragen → löschen → lokale Daten weg. Kommt keine
  Antwort, behauptet die App nie, es sei nichts gelöscht; der neue Versuch zeigt den Stand (`account_gone` = Erfolg).
- Der Service-Role-Key bleibt ausschließlich in Supabase, nie im Frontend.

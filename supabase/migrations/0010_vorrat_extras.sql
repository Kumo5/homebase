-- =====================================================================================================
-- 0010 Vorrat: Gesamtbild je Lagerort, Weggeworfen, Im Vorrat seit / Eingefroren am, Haltbarkeit (Phase 4d)
-- Konzept: docs/DATENBANK.md Abschnitt 5 („Vorrat“).
--
-- Entscheidungen (mit dem Nutzer, 2026-12-19):
--   * Gesamtbild je Lagerort (z. B. Foto vom offenen Kühlschrank) mit Aufnahmezeitpunkt. Dateien liegen im
--     selben privaten Bucket wie die Artikelfotos, aber im Ordner "vorrat": <haushalt>/vorrat/<uuid>.<endung>.
--   * "Weggeworfen" statt "Aufgebraucht": Spalte outcome am Posten. Leer = noch da (oder alte Zeile, zählt als
--     aufgebraucht). Die App setzt outcome zusammen mit deleted_at und löscht beides bei "Rückgängig".
--     Bewusst KEINE Regel "outcome nur mit deleted_at": eine Regel über zwei Spalten könnte einen Upload, der
--     sich mit einer Änderung eines anderen Geräts überschneidet, dauerhaft blockieren.
--   * "Im Vorrat seit" (im Gefrier-Lagerort angezeigt als "Eingefroren am"): Spalte stored_on am Posten.
--     Leer bei alten Posten (die App zeigt dann das Anlegedatum).
--   * Haltbarkeit je Artikel ("hält ca. … Tage"): Spalte shelf_life_days an items. Die App schlägt damit das
--     Ablaufdatum vor. Gehört zum Artikel, weil sie für jeden Posten desselben Artikels gilt.
--
-- Nur neue, leere Spalten und eine erweiterte Pfad-Prüfung. Keine neue Tabelle, keine Daten werden geändert.
-- Unberührt bleiben: households, household_members, profiles, categories, stores, priorities, shopping_lists,
-- shopping_list_entries, pantry_minimums, storage.buckets und die Regeln auf storage.objects.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Pfad-Prüfung für Bilder: neben "einkauf" auch der Ordner "vorrat".
--    Gleiche Signatur → die bestehenden Prüfregeln an items/categories und die Storage-Regeln nutzen sie weiter.
--    Pfade im Ordner "einkauf" bleiben gültig, alles andere bleibt abgelehnt.
-- -----------------------------------------------------------------------------------------------------
create or replace function homebase_private.storage_household(path text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(einkauf|vorrat)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$'
    then left(path, 36)::uuid
  end;
$$;

-- Rechte wie in 0007 (create or replace behält sie, hier nur zur Sicherheit noch einmal ausdrücklich)
revoke execute on function homebase_private.storage_household(text) from public, anon;
grant execute on function homebase_private.storage_household(text) to authenticated, service_role;


-- -----------------------------------------------------------------------------------------------------
-- 2) Lagerort: Gesamtbild und wann es aufgenommen wurde.
--    Pfad muss im Ordner des EIGENEN Haushalts liegen (wie bei Artikeln). Ein Aufnahmezeitpunkt ohne Bild
--    ergibt keinen Sinn und wird abgelehnt.
-- -----------------------------------------------------------------------------------------------------
alter table homebase.storage_locations
  add column image_path     text,
  add column image_taken_at timestamptz,
  add constraint storage_locations_bild_im_eigenen_haushalt
    check (image_path is null or coalesce(homebase_private.storage_household(image_path) = household_id, false)),
  add constraint storage_locations_aufnahme_nur_mit_bild
    check (image_taken_at is null or image_path is not null),
  add constraint storage_locations_aufnahme_sinnvoll
    check (image_taken_at is null or image_taken_at between '2000-01-01' and '2200-01-01');


-- -----------------------------------------------------------------------------------------------------
-- 3) Posten: wie er den Vorrat verlassen hat, und seit wann er da ist.
-- -----------------------------------------------------------------------------------------------------
alter table homebase.pantry_stock
  add column outcome   text check (outcome in ('aufgebraucht', 'weggeworfen')),
  add column stored_on date check (stored_on between '2000-01-01' and '2199-12-31');


-- -----------------------------------------------------------------------------------------------------
-- 4) Artikel: ungefähre Haltbarkeit in Tagen (1 Tag bis 10 Jahre).
-- -----------------------------------------------------------------------------------------------------
alter table homebase.items
  add column shelf_life_days integer check (shelf_life_days between 1 and 3650);

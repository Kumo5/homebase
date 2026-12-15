-- =====================================================================================================
-- 0007 Bilder: Fotos für Artikel und eigene Kategorie-Bilder (Phase 3d)
-- Konzept: docs/DATENBANK.md Abschnitt 6 (Storage), Plan vom Nutzer bestätigt am 2026-12-15.
--
-- Entscheidungen:
--   * Bilder gehören zum Artikel bzw. zur Kategorie → gemeinsam im Haushalt, nichts Privates.
--   * In der Datenzeile steht nur der Pfad (image_path). Die Datei liegt im PRIVATEN Bucket "homebase-files".
--   * Pfad immer: <household_id>/einkauf/<zufällige-uuid>.<webp|jpg|png>
--     Die App verkleinert vorher auf höchstens 800 px. Limit hier: 2 MB, nur JPEG/PNG/WebP.
--     (DATENBANK.md §6 sah 10 MB und PDF/HEIC vor: Das kommt erst mit Phase 10 „Dokumente“.)
--   * Dateien sind unveränderlich: Ein neues Bild bekommt eine neue ID. Deshalb gibt es KEINE Regel zum
--     Überschreiben (update). Hochladen, Lesen und Löschen nur im eigenen Haushalt.
--
-- Nur zwei neue, leere Spalten, eine Hilfsfunktion, ein Bucket und drei Regeln für den Bucket.
-- Bestehende Daten bleiben unverändert. Unberührt: households, household_members, profiles,
-- stores, shopping_lists, shopping_list_entries, shopping_priorities.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Hilfsfunktion: Haushalt aus einem Dateipfad lesen.
--    Gibt die Haushalts-ID nur zurück, wenn der GANZE Pfad genau dem Muster entspricht, sonst null.
--    null heißt in den Regeln unten immer „kein Zugriff“ (kein Fehler bei unsinnigen Pfaden).
--    immutable: nur Textvergleich, liest keine Tabellen.
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.storage_household(path text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/einkauf/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$'
    then left(path, 36)::uuid
  end;
$$;

revoke execute on function homebase_private.storage_household(text) from public, anon;
grant execute on function homebase_private.storage_household(text) to authenticated, service_role;


-- -----------------------------------------------------------------------------------------------------
-- 2) Neue Spalten: Pfad zum Bild (leer = kein Bild). Der Pfad muss im Ordner des EIGENEN Haushalts liegen.
--    coalesce(…, false): Ein Pfad in falscher Form ergibt null, und null würde eine Prüfregel sonst bestehen.
-- -----------------------------------------------------------------------------------------------------
alter table homebase.items
  add column image_path text,
  add constraint items_bild_im_eigenen_haushalt
    check (image_path is null or coalesce(homebase_private.storage_household(image_path) = household_id, false));

alter table homebase.categories
  add column image_path text,
  add constraint categories_bild_im_eigenen_haushalt
    check (image_path is null or coalesce(homebase_private.storage_household(image_path) = household_id, false));


-- -----------------------------------------------------------------------------------------------------
-- 3) Privater Bucket mit Größen- und Typ-Grenze (prüft die Storage-Schnittstelle beim Hochladen)
-- -----------------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('homebase-files', 'homebase-files', false, 2097152, array['image/webp', 'image/jpeg', 'image/png']);


-- -----------------------------------------------------------------------------------------------------
-- 4) Regeln (RLS) auf storage.objects, nur für diesen Bucket und nur für angemeldete Nutzer.
--    RLS ist auf storage.objects von Supabase aus bereits eingeschaltet (geprüft).
--    Lesen: Mitglied des Haushalts im Pfad. Hochladen/Löschen: Eigentümer oder Mitglied (nicht Gast).
--    Kein update: Dateien werden nie überschrieben.
-- -----------------------------------------------------------------------------------------------------
create policy "homebase-files: lesen" on storage.objects for select to authenticated
  using ( bucket_id = 'homebase-files'
          and homebase_private.is_household_member(homebase_private.storage_household(name)) );

create policy "homebase-files: hochladen" on storage.objects for insert to authenticated
  with check ( bucket_id = 'homebase-files'
               and homebase_private.can_write(homebase_private.storage_household(name)) );

create policy "homebase-files: löschen" on storage.objects for delete to authenticated
  using ( bucket_id = 'homebase-files'
          and homebase_private.can_write(homebase_private.storage_household(name)) );

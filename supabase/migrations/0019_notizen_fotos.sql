-- =====================================================================================================
-- 0019 Fotos in Notizen (Phase 5e)
-- Konzept: docs/VISION.md 6.8, docs/DATENBANK.md Abschnitt 6.
--
-- Zwei neue Ordner je Haushalt im vorhandenen, privaten Bucket homebase-files:
--   <haushalt>/notizen/<uuid>.<endung>           Fotos gemeinsamer Notizen: lesen alle Mitglieder, schreiben keine Gäste
--   <haushalt>/privat/<person>/<uuid>.<endung>   Fotos privater Notizen: nur die eigene Person
-- Der Verweis auf ein Foto steht im Text der Notiz, deshalb keine neue Tabelle.
--
-- Geändert wird Bestehendes nur an EINER Stelle: account_deletion_files nennt zusätzlich die privaten Fotos des Kontos.
-- Nicht berührt: alle Tabellen mit ihren Daten, alle vorhandenen Dateien, die drei bisherigen Regeln auf
-- storage.objects, der Bucket (privat, 2 MB, WebP/JPEG/PNG) und die Serverfunktionen.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Zu welchem Haushalt und welcher Person gehört ein Notizfoto? (leer = kein gültiger Pfad)
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.note_file_household(path text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(notizen|privat/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$'
    then left(path, 36)::uuid
  end;
$$;

create function homebase_private.note_file_owner(path text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when homebase_private.note_file_household(path) is not null and split_part(path, '/', 2) = 'privat'
    then split_part(path, '/', 3)::uuid
  end;
$$;

revoke execute on function
  homebase_private.note_file_household(text),
  homebase_private.note_file_owner(text)
from public, anon;
grant execute on function
  homebase_private.note_file_household(text),
  homebase_private.note_file_owner(text)
to authenticated, service_role;


-- -----------------------------------------------------------------------------------------------------
-- 2) Drei zusätzliche Regeln. Gemeinsam: wie bei den anderen Bildern. Privat: nur die eigene Person.
--    Kein update: Dateien werden nie überschrieben oder verschoben.
-- -----------------------------------------------------------------------------------------------------
create policy "homebase-files: notizfotos lesen" on storage.objects for select to authenticated
  using ( bucket_id = 'homebase-files'
          and homebase_private.is_household_member(homebase_private.note_file_household(name))
          and coalesce(homebase_private.note_file_owner(name) = (select auth.uid()),
                       split_part(name, '/', 2) = 'notizen') );

create policy "homebase-files: notizfotos hochladen" on storage.objects for insert to authenticated
  with check ( bucket_id = 'homebase-files'
               and homebase_private.can_write(homebase_private.note_file_household(name))
               and coalesce(homebase_private.note_file_owner(name) = (select auth.uid()),
                            split_part(name, '/', 2) = 'notizen') );

create policy "homebase-files: notizfotos löschen" on storage.objects for delete to authenticated
  using ( bucket_id = 'homebase-files'
          and homebase_private.can_write(homebase_private.note_file_household(name))
          and coalesce(homebase_private.note_file_owner(name) = (select auth.uid()),
                       split_part(name, '/', 2) = 'notizen') );


-- -----------------------------------------------------------------------------------------------------
-- 3) Konto löschen (0015): eigene private Fotos kommen mit auf die Löschliste. Neu ist nur die Zeile mit „or“.
--    „create or replace“ behält die Rechte.
-- -----------------------------------------------------------------------------------------------------
create or replace function homebase_private.account_deletion_files(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from homebase_private.account_households(p_user) x where x.action = 'blocked') then
    raise exception 'last_owner' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(o.name), '[]')
      from storage.objects o
     where o.bucket_id = 'homebase-files'
       and (split_part(o.name, '/', 1) in
             (select x.household_id::text from homebase_private.account_households(p_user) x where x.action = 'delete')
            or homebase_private.note_file_owner(o.name) = p_user)
  );
end;
$$;

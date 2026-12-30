-- =====================================================================================================
-- 0026: Farben und Aufnahmen in Notizen (Block D, docs/VISION.md 6.10)
--   1) Notizen bekommen eine Spalte für die Farbe. Vorhandene Notizen bleiben ohne Farbe, keine Zeile wird geändert.
--   2) Der Datei-Speicher nimmt zusätzlich zwei Audio-Formate an. Die Endungen m4a und webm gelten nur in den beiden Ordnern der
--      Notizen, Dateiart und Größe für den ganzen Bucket (das geht in Supabase nicht je Ordner).
--   3) Eine zusätzliche Speicher-Regel hält Bilder auf dem Server bei 2 MB, nur Aufnahmen dürfen bis 5 MB groß sein.
--
-- Geändert wird Bestehendes an drei Stellen: die Funktion notes_guard (kennt die Farbe), die Funktion note_file_household
-- (kennt die Endungen m4a und webm) und die Einstellungen des Buckets homebase-files.
-- Nicht berührt: alle anderen Tabellen, alle vorhandenen Notizen, Konten und Dateien, alle vorhandenen Regeln (RLS), auch die des Speichers.
-- Dass Private privat bleiben und Gäste nur lesen, regeln weiter die vorhandenen Regeln aus 0019: Sie gelten je Ordner, nicht je Dateiart.
-- =====================================================================================================

-- 1) Farbe: eine der sechs festen oder eine eigene als #rrggbb, sonst lehnt der Server ab ----------------------
alter table homebase.notes
  add column color text
  constraint notes_farbe_gueltig check (color in ('rot', 'orange', 'gelb', 'gruen', 'blau', 'lila') or color ~ '^#[0-9a-f]{6}$');

-- Wie in 0018, neu ist nur „new.color := null“: Von einer schon privat gestellten Notiz bleibt auch die Farbe geheim
create or replace function homebase_private.notes_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  sent homebase.notes := new;
begin
  if tg_op = 'INSERT' then
    -- Gemeinsam angelegt und privat gestellt, bevor sie je hochgeladen war: Inhalt gar nicht erst speichern
    if new.moved_to_private then
      new.title := '–';
      new.body_md := '';
      new.tags := '{}';
      new.pinned := false;
      new.color := null;
      new.deleted_at := coalesce(new.deleted_at, now());
    end if;
  else
    -- „Konto löschen“ (0015) muss created_by auch hier übergeben können
    if coalesce((select auth.role()), '') = 'service_role' then
      return new;
    end if;

    if old.moved_to_private
       or (old.visibility = 'household' and new.visibility = 'private')
       -- Privat stellen darf nur, wer die Notiz angelegt hat (auch gegen eine alte oder manipulierte App)
       or (new.moved_to_private and old.created_by is distinct from (select auth.uid())) then
      -- Änderung verwerfen, aber als angenommen gelten lassen (ältere Fassungen verwirft weiter der Sync-Trigger)
      new := old;
      new.updated_at := sent.updated_at;
    elsif new.moved_to_private then
      -- Privat stellen gewinnt immer, auch gegen eine neuere Änderung. Inhalt bleibt, wie ihn die anderen schon kennen.
      -- War die Zeile auf dem Server noch privat (offline gemeinsam und gleich wieder privat), bleibt sie es: nur löschen
      new := old;
      new.moved_to_private := old.visibility = 'household';
      new.deleted_at := coalesce(sent.deleted_at, now());
      new.updated_at := greatest(sent.updated_at, old.updated_at);
    end if;
  end if;

  -- Tags aufräumen statt ablehnen: ohne Leere und Doppelte (Groß-/Kleinschreibung egal), Reihenfolge bleibt
  new.tags := coalesce((
    select array_agg(y.tag order by y.pos)
      from (select x.tag, x.pos
              from (select distinct on (lower(r.tag)) r.tag, r.pos
                      from (select btrim(left(btrim(u.tag), 30)) as tag, u.pos
                              from unnest(new.tags) with ordinality as u (tag, pos)) r
                     where r.tag <> ''
                     order by lower(r.tag), r.pos) x
             order by x.pos
             limit 10) y), '{}');
  return new;
end;
$$;


-- 2) Aufnahmen in den Ordnern „notizen“ und „privat“ ----------------------------------------------------------
-- Wie in 0019, neu sind nur die Endungen m4a und webm
create or replace function homebase_private.note_file_household(path text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(notizen|privat/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png|m4a|webm)$'
    then left(path, 36)::uuid
  end;
$$;

-- 5 MB statt 2 MB: So passen 5 Minuten auch dann, wenn ein Gerät schlecht komprimiert. Für Bilder gilt Abschnitt 3.
update storage.buckets
   set file_size_limit    = 5242880,
       allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png', 'audio/mp4', 'audio/webm']
 where id = 'homebase-files';


-- 3) Über 2 MB nur Aufnahmen -----------------------------------------------------------------------------------
-- Der Speicher fragt die Regeln zweimal: vor dem Hochladen (da steht „size“ noch nicht fest) und danach mit der echten Größe.
-- Wer mit einem Upload-Link hochlädt, wird danach nicht mehr geprüft: Solche Links gibt es für diesen Bucket nicht (die App nutzt keine).
create policy "homebase-files: Bilder bis 2 MB (zusätzlich)"
  on storage.objects
  as restrictive
  for insert
  to authenticated
  with check (
    bucket_id <> 'homebase-files'
    or (not storage.allow_only_operation('storage.object.sign_upload_url')
        and (metadata ->> 'size' is null
             or (metadata ->> 'size')::bigint <= 2097152
             or (name ~ '\.(m4a|webm)$' and coalesce(metadata ->> 'mimetype', '') like 'audio/%'))));

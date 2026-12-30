-- Rückweg zu 0026 (Farben und Aufnahmen in Notizen). NUR im Notfall und nach Rücksprache: Alle Farben der Notizen gehen verloren.
-- Reihenfolge: ZUERST die vorige Fassung der App veröffentlichen, dann dieses SQL. Die neue schickt „color“ mit, ohne die Spalte ließen sich
-- Notizen nicht mehr hochladen. Private Aufnahmen stehen danach nicht mehr auf der Löschliste von „Konto löschen“ und müssen dann von Hand weg.
-- Texte, Fotos und die Dateien der Aufnahmen bleiben liegen; abspielen lassen sich Aufnahmen danach nicht mehr.
begin;
-- Beide Funktionen genau wie in 0018 und 0019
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

create or replace function homebase_private.note_file_household(path text)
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

alter table homebase.notes drop column color;

drop policy "homebase-files: Bilder bis 2 MB (zusätzlich)" on storage.objects;

update storage.buckets
   set file_size_limit    = 2097152,
       allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png']
 where id = 'homebase-files';
commit;

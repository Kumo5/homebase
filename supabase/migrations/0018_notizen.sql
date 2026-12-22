-- =====================================================================================================
-- 0018 Notizen (Phase 5c)
-- Konzept: docs/DATENBANK.md Abschnitt 5 („Notizen“).
--
-- Entscheidungen:
--   * Eine Tabelle. Der Text ist Markdown, Abhak-Listen stehen als „- [ ] …“ im Text (keine eigene Tabelle).
--   * visibility wie bei den Aufgaben (0016): 'household' = alle im Haushalt, 'private' = nur wer sie angelegt hat.
--     Gemeinsame Notizen dürfen alle Mitglieder ändern, Gäste nur lesen.
--   * Gemeinsam → privat geht wie bei den Aufgaben nur als Umzug (moved_to_private, private Kopie mit neuer ID) und nur
--     durch die Person, die die Notiz angelegt hat. Der Schutz im Server (notes_guard) folgt tasks_guard.
--   * Tags stehen direkt an der Notiz. So verraten die Tags privater Notizen nichts, und es gibt nichts zu verwalten.
--     Der Server räumt sie auf (Leerzeichen, Doppelte, höchstens 10 zu je 30 Zeichen), statt den Upload abzulehnen.
--   * pinned (angeheftet) gilt für alle, die die Notiz sehen.
--   * Private Notizen senden KEIN Realtime-Signal.
--
-- Geändert wird Bestehendes nur an EINER Stelle: Die Funktion delete_account kennt die neue Tabelle.
-- Nicht berührt: alle vorhandenen Tabellen mit ihren Daten, Regeln (RLS) und Triggern.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Tabelle und Indizes
-- -----------------------------------------------------------------------------------------------------
create table homebase.notes (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  title             text not null check (char_length(title) between 1 and 200),
  body_md           text not null default '' check (char_length(body_md) <= 50000),
  tags              text[] not null default '{}' check (cardinality(tags) <= 10),
  pinned            boolean not null default false,
  visibility        text not null default 'household' check (visibility in ('household', 'private')),
  moved_to_private  boolean not null default false,   -- Rest einer Notiz, die jemand privat gestellt hat
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  constraint notes_verschoben_ist_geloescht check (not moved_to_private or (visibility = 'household' and deleted_at is not null))
);

create index notes_household_sync_idx on homebase.notes (household_id, server_updated_at);
create index notes_created_by_idx     on homebase.notes (created_by);


-- -----------------------------------------------------------------------------------------------------
-- 2) Schutz für „Nur für mich“ und Sync-Trigger. Vor-Trigger laufen nach Namen: notes_guard vor notes_sync.
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.notes_guard()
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

create trigger notes_guard before insert or update on homebase.notes
  for each row execute function homebase_private.notes_guard();
create trigger notes_sync before insert or update on homebase.notes
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');

revoke execute on function homebase_private.notes_guard() from public, anon, authenticated;


-- -----------------------------------------------------------------------------------------------------
-- 3) Tabellenrechte (KEIN delete, Entfernen = deleted_at) und Row Level Security, wie bei tasks
-- -----------------------------------------------------------------------------------------------------
revoke all on homebase.notes from public, anon, authenticated;
grant select, insert, update on homebase.notes to authenticated;
grant all on homebase.notes to service_role;

alter table homebase.notes enable row level security;

create policy "notes: lesen" on homebase.notes for select to authenticated
  using ( (select homebase_private.is_household_member(household_id))
          and (visibility = 'household' or created_by = (select auth.uid())) );
create policy "notes: anlegen" on homebase.notes for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "notes: ändern" on homebase.notes for update to authenticated
  using      ( (select homebase_private.can_write(household_id))
               and (visibility = 'household' or created_by = (select auth.uid())) )
  with check ( (select homebase_private.can_write(household_id))
               and (visibility = 'household' or created_by = (select auth.uid())) );


-- -----------------------------------------------------------------------------------------------------
-- 4) Realtime-Signale nur für gemeinsame Notizen. notify_shared_tasks (0016) prüft allein visibility und nimmt den
--    Tabellennamen vom Trigger, passt also unverändert.
-- -----------------------------------------------------------------------------------------------------
create trigger realtime_insert after insert on homebase.notes
  referencing new table as changed_rows for each statement execute function homebase_private.notify_shared_tasks();
create trigger realtime_update after update on homebase.notes
  referencing new table as changed_rows for each statement execute function homebase_private.notify_shared_tasks();


-- -----------------------------------------------------------------------------------------------------
-- 5) Konto löschen (0015/0016/0017) kennt die neue Tabelle: private Notizen werden gelöscht, gemeinsame übergeben.
--    Einzige Änderungen: das zweite „delete“ und 'notes' in der Liste. „create or replace“ behält die Rechte.
-- -----------------------------------------------------------------------------------------------------
create or replace function homebase_private.delete_account(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  h      record;
  others homebase.household_members[];
  heir   uuid;
  tbl    text;
  files  jsonb;
begin
  -- Nur mit Server-Rechten: Sonst hielte der Sync-Trigger created_by und user_id fest (0001)
  if coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  -- Konto zuerst sperren: Gleichzeitige Uploads anderer Geräte dieses Kontos warten und scheitern danach.
  -- Blockieren sich beide gegenseitig, bricht Postgres einen ab; dann ist nichts gelöscht, neuer Versuch klappt
  perform 1 from auth.users u where u.id = p_user for update;
  if not found then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  -- Betroffene Haushalte sperren (feste Reihenfolge), damit sich Rollen währenddessen nicht ändern
  perform 1 from homebase.households hh
   where hh.id in (select x.household_id from homebase_private.account_households(p_user) x)
   order by hh.id for update;

  files := homebase_private.account_deletion_files(p_user);  -- bricht ab, wenn gesperrt ('last_owner')

  for h in select * from homebase_private.account_households(p_user) loop
    if h.action = 'delete' then
      -- Frühere Mitglieder merken: Ihre Geräte sollen noch erfahren, dass der Haushalt weg ist
      others := array(select m from homebase.household_members m
                       where m.household_id = h.household_id and m.user_id <> p_user);
      delete from homebase.households where id = h.household_id;  -- cascade: Mitglieder und alle Inhalte
      if cardinality(others) > 0 then
        insert into homebase.households (id, name, created_by, deleted_at)
          values (h.household_id, 'Gelöschter Haushalt', others[1].user_id, now());
        insert into homebase.household_members (id, household_id, user_id, role, created_by, created_at, updated_at, deleted_at)
          select o.id, o.household_id, o.user_id, o.role, o.user_id, o.created_at, o.updated_at, coalesce(o.deleted_at, now())
            from unnest(others) o;
      end if;
    else
      -- Haushalt bleibt: Als Ersteller tritt der dienstälteste aktive Eigentümer an die Stelle des Kontos
      select m.user_id into heir from homebase.household_members m
       where m.household_id = h.household_id and m.user_id <> p_user
       order by (m.deleted_at is null and m.role = 'owner') desc, (m.deleted_at is null) desc, m.created_at, m.id
       limit 1;

      update homebase.households set created_by = heir where id = h.household_id and created_by = p_user;
      -- Private Aufgaben und Notizen des Kontos endgültig löschen, nie übergeben (cascade: Erledigt-Einträge)
      delete from homebase.tasks
       where household_id = h.household_id and created_by = p_user and visibility = 'private';
      delete from homebase.notes
       where household_id = h.household_id and created_by = p_user and visibility = 'private';

      -- Bewusst eine feste Liste: Fehlt hier eine neue Tabelle, schlägt das Löschen unten sichtbar fehl.
      -- Tabellen mit privaten Zeilen (visibility) müssen diese hier VORHER löschen, nicht übergeben!
      foreach tbl in array array['household_members', 'categories', 'stores', 'items', 'shopping_lists',
        'shopping_list_entries', 'shopping_priorities', 'storage_locations', 'pantry_stock', 'pantry_minimums',
        'tasks', 'task_completions', 'task_categories', 'notes'] loop
        execute format('update homebase.%I set created_by = $1 where household_id = $2 and created_by = $3', tbl)
          using heir, h.household_id, p_user;
      end loop;
      update homebase.shopping_list_entries set checked_by = null
       where household_id = h.household_id and checked_by = p_user;

      -- Offene Einladungen zurückziehen; die Notiz an der eigenen Einladung („für …“) entfernen
      update homebase.household_invitations set revoked_at = now()
       where household_id = h.household_id and created_by = p_user and used_at is null and revoked_at is null;
      update homebase.household_invitations set label = null
       where household_id = h.household_id and used_by = p_user;

      update homebase.household_members
         set user_id = null, display_name = null,
             account_deleted_at = case when deleted_at is null then now() end,
             deleted_at = coalesce(deleted_at, now()),
             updated_at = greatest(now(), updated_at + interval '1 millisecond')
       where household_id = h.household_id and user_id = p_user;
    end if;
  end loop;

  delete from homebase_private.invitation_attempts where key = 'user:' || p_user::text;
  -- cascade: Profil und Sitzungen. Verweist noch etwas auf das Konto, bricht hier ALLES ab.
  delete from auth.users where id = p_user;
  return files;
end;
$$;

-- =====================================================================================================
-- 0020 Kalender (Phase 6a)
-- Konzept: docs/VISION.md 6.2, docs/DATENBANK.md Abschnitt 5 („Kalender“).
--
-- Entscheidungen (mit dem Nutzer, 2026-12-23):
--   * Zwei Tabellen: calendar_events (Termine) und calendar_event_changes (ein einzelner Tag einer Serie, geändert oder
--     abgesagt). Aufgaben, Putzplan und Feiertage werden im Kalender nur angezeigt, nie hierher kopiert.
--   * Tag und Uhrzeit stehen so da, wie sie an der Wand hängen (date + time, keine Zeitzonen). Ohne Uhrzeit = ganztägig.
--   * visibility wie bei Aufgaben und Notizen: 'household' = alle im Haushalt, 'private' = nur wer den Termin angelegt
--     hat. Gemeinsame Termine dürfen alle Mitglieder ändern und löschen, Gäste nur lesen.
--   * Teilnehmer sind Mitgliedschaften (nicht Konten), private Termine haben keine. Der Server räumt die Liste auf.
--   * Gemeinsam → privat geht wie bisher nur als Umzug (moved_to_private, private Kopie mit neuer ID) und nur durch die
--     Person, die den Termin angelegt hat. Der Schutz im Server folgt notes_guard.
--   * Ein geänderter Tag enthält den vollständigen Termin für diesen Tag. visibility sagt dort, wofür der Inhalt gemeint
--     war: Schickt ein Gerät mit altem Stand privat Gemeintes zu einem inzwischen gemeinsamen Termin, wird es verworfen.
--     Feste ID in der App (UUID v5 aus Termin + Tag), damit zwei Offline-Geräte nie zwei Zeilen für denselben Tag anlegen.
--   * Private Termine senden KEIN Realtime-Signal.
--   * Bundesland für die Feiertage je Haushalt (holiday_region, leer = keine Feiertage anzeigen). Benutzt wird es erst in
--     6b, steht aber schon hier, damit 6b keine eigene Migration braucht. Ändern dürfen es wie den Namen nur Eigentümer.
--
-- Geändert wird Bestehendes nur an ZWEI Stellen: households bekommt eine leere Spalte (keine Zeile und kein Zeitstempel
-- ändert sich), und die Funktion delete_account kennt die neuen Tabellen.
-- Nicht berührt: Mitglieder, Einladungen, Profile, Einkauf, Vorrat, Aufgaben, Putzplan, Notizen, Fotos, alle
-- vorhandenen Regeln (RLS) und Trigger.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Tabellen und Indizes. Verweise bleiben im SELBEN Haushalt (zusammengesetzter Fremdschlüssel).
-- -----------------------------------------------------------------------------------------------------
create table homebase.calendar_events (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  title             text not null check (char_length(title) between 1 and 200),
  starts_on         date not null check (starts_on between '1900-01-01' and '2200-12-31'),
  start_time        time,                              -- leer = ganztägig
  ends_on           date not null,                     -- letzter Tag (einschließlich)
  end_time          time,                              -- freiwillig
  location          text check (char_length(location) <= 200),
  notes             text check (char_length(notes) <= 5000),
  color             text not null default 'blau'       -- Name eines Design-Tokens, wie bei den Kategorien (0017)
                      check (color in ('rot', 'orange', 'gelb', 'gruen', 'blau', 'lila', 'grau')),
  recurrence        text check (                       -- dieselben Regeln wie bei den Aufgaben (0016)
    recurrence ~ '^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;INTERVAL=[1-9][0-9]{0,2})?(;BYDAY=(MO|TU|WE|TH|FR|SA|SU)(,(MO|TU|WE|TH|FR|SA|SU))*)?(;BYMONTHDAY=([1-9]|[12][0-9]|3[01]))?(;UNTIL=[0-9]{8})?$'
    and (recurrence !~ 'BYDAY=' or recurrence ~ '^FREQ=WEEKLY')
    and (recurrence !~ 'BYMONTHDAY=' or recurrence ~ '^FREQ=(MONTHLY|YEARLY)')),
  participants      uuid[] not null default '{}',      -- Mitgliedschaften; leer = niemand bestimmtes
  visibility        text not null default 'household' check (visibility in ('household', 'private')),
  moved_to_private  boolean not null default false,    -- Rest eines Termins, den jemand privat gestellt hat
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  unique (household_id, id),
  constraint calendar_events_dauer check (ends_on between starts_on and starts_on + 366),
  constraint calendar_events_ende  check (end_time is null or (start_time is not null and (ends_on > starts_on or end_time >= start_time))),
  constraint calendar_events_verschoben_ist_geloescht check (not moved_to_private or (visibility = 'household' and deleted_at is not null))
);

create table homebase.calendar_event_changes (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  event_id          uuid not null,
  original_on       date not null check (original_on between '1900-01-01' and '2200-12-31'),  -- welcher Tag der Serie
  cancelled         boolean not null default false,    -- abgesagt; dann ist der Rest egal
  title             text check (char_length(title) between 1 and 200),
  starts_on         date check (starts_on between '1900-01-01' and '2200-12-31'),
  start_time        time,
  ends_on           date,
  end_time          time,
  location          text check (char_length(location) <= 200),
  notes             text check (char_length(notes) <= 5000),
  color             text not null default 'blau'
                      check (color in ('rot', 'orange', 'gelb', 'gruen', 'blau', 'lila', 'grau')),
  participants      uuid[] not null default '{}',
  visibility        text not null default 'household' check (visibility in ('household', 'private')),
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  foreign key (household_id, event_id) references homebase.calendar_events (household_id, id) on delete cascade,
  constraint calendar_event_changes_inhalt check (cancelled or (title is not null and starts_on is not null and ends_on is not null)),
  constraint calendar_event_changes_dauer  check (ends_on between starts_on and starts_on + 366),
  constraint calendar_event_changes_ende   check (end_time is null or (start_time is not null and (ends_on > starts_on or end_time >= start_time)))
);

create index calendar_events_household_sync_idx        on homebase.calendar_events (household_id, server_updated_at);
create index calendar_events_created_by_idx            on homebase.calendar_events (created_by);
create index calendar_event_changes_household_sync_idx on homebase.calendar_event_changes (household_id, server_updated_at);
create index calendar_event_changes_created_by_idx     on homebase.calendar_event_changes (created_by);
create index calendar_event_changes_event_idx          on homebase.calendar_event_changes (household_id, event_id);


-- -----------------------------------------------------------------------------------------------------
-- 2) Teilnehmer aufräumen statt ablehnen: nur Mitgliedschaften dieses Haushalts (auch ehemalige), jede einmal,
--    höchstens 50, Reihenfolge bleibt. Läuft mit den Rechten des Aufrufers.
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.clean_participants(ids uuid[], hid uuid)
returns uuid[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(y.id order by y.pos), '{}')
    from (select m.id, min(r.pos) as pos
            from unnest(ids) with ordinality as r (id, pos)
            join homebase.household_members m on m.id = r.id and m.household_id = hid
           group by m.id
           order by min(r.pos)
           limit 50) y;
$$;

revoke execute on function homebase_private.clean_participants(uuid[], uuid) from public, anon;
grant execute on function homebase_private.clean_participants(uuid[], uuid) to authenticated, service_role;


-- -----------------------------------------------------------------------------------------------------
-- 3) Schutz für „Nur für mich“ und Sync-Trigger. Vor-Trigger laufen nach Namen: …_guard vor …_sync.
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.calendar_events_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  sent homebase.calendar_events := new;
  hid  uuid := new.household_id;
begin
  if tg_op = 'INSERT' then
    -- Gemeinsam angelegt und privat gestellt, bevor er je hochgeladen war: Inhalt gar nicht erst speichern
    if new.moved_to_private then
      new.title := '–';
      new.starts_on := '2000-01-01';
      new.start_time := null;
      new.ends_on := '2000-01-01';
      new.end_time := null;
      new.location := null;
      new.notes := null;
      new.color := 'grau';
      new.recurrence := null;
      new.participants := '{}';
      new.deleted_at := coalesce(new.deleted_at, now());
    end if;
  else
    -- „Konto löschen“ (0015) muss created_by auch hier übergeben können
    if coalesce((select auth.role()), '') = 'service_role' then
      return new;
    end if;
    hid := old.household_id;   -- der Haushalt steht fest (setzt danach der Sync-Trigger durch)

    if old.moved_to_private
       or (old.visibility = 'household' and new.visibility = 'private')
       -- Privat stellen darf nur, wer den Termin angelegt hat (auch gegen eine alte oder manipulierte App)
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

  new.participants := case when new.visibility = 'private' then '{}'
                           else homebase_private.clean_participants(new.participants, hid) end;
  return new;
end;
$$;

-- Einzelne Tage folgen immer ihrem Termin: Privat Gemeintes landet nie bei einem gemeinsamen Termin, und an einem privat
-- gestellten Termin ändert sich nichts mehr.
create function homebase_private.calendar_event_changes_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  sent   homebase.calendar_event_changes := new;
  termin record;
begin
  if tg_op = 'UPDATE' then
    if coalesce((select auth.role()), '') = 'service_role' then
      return new;
    end if;
    new.household_id := old.household_id;
    new.event_id := old.event_id;
  end if;

  -- Sperre, damit der Termin nicht im selben Moment gemeinsam wird. Fremde private Termine findet die Abfrage nicht
  -- (Regeln des Aufrufers); die Regeln unten lehnen die Zeile dann ab.
  select e.visibility, e.moved_to_private into termin
    from homebase.calendar_events e
   where e.id = new.event_id and e.household_id = new.household_id
     for share;
  if not found then
    return new;
  end if;

  if termin.moved_to_private or (termin.visibility = 'household' and new.visibility = 'private') then
    if tg_op = 'UPDATE' then
      new := old;                       -- verwerfen, aber als angenommen gelten lassen
      new.updated_at := sent.updated_at;
      return new;
    end if;
    -- Noch keine Zeile da: nur eine leere, gelöschte anlegen. visibility bleibt, wie sie geschickt wurde: Bei einem Upsert
    -- auf eine vorhandene Zeile erkennt der Zweig oben daran, dass er verwerfen muss
    if termin.moved_to_private then
      new.original_on := '2000-01-01';
    end if;
    new.cancelled := true;
    new.title := null;
    new.starts_on := null;
    new.start_time := null;
    new.ends_on := null;
    new.end_time := null;
    new.location := null;
    new.notes := null;
    new.color := 'grau';
    new.participants := '{}';
    new.deleted_at := coalesce(new.deleted_at, now());
    return new;
  end if;

  new.visibility := termin.visibility;
  new.participants := case when new.visibility = 'private' then '{}'
                           else homebase_private.clean_participants(new.participants, new.household_id) end;
  return new;
end;
$$;

-- Wird ein privater Termin gemeinsam, werden es seine einzelnen Tage mit. Dabei bekommen sie einen neuen
-- server_updated_at (Sync-Trigger), sonst kämen sie bei den anderen nie an.
create function homebase_private.calendar_events_became_shared()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update homebase.calendar_event_changes c set visibility = 'household'
   where c.household_id = new.household_id and c.event_id = new.id;
  return null;
end;
$$;

create trigger calendar_events_guard before insert or update on homebase.calendar_events
  for each row execute function homebase_private.calendar_events_guard();
create trigger calendar_events_sync before insert or update on homebase.calendar_events
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');
create trigger calendar_events_became_shared after update on homebase.calendar_events
  for each row when (old.visibility = 'private' and new.visibility = 'household')
  execute function homebase_private.calendar_events_became_shared();

create trigger calendar_event_changes_guard before insert or update on homebase.calendar_event_changes
  for each row execute function homebase_private.calendar_event_changes_guard();
create trigger calendar_event_changes_sync before insert or update on homebase.calendar_event_changes
  for each row execute function homebase_private.sync_before_write('household_id', 'event_id', 'original_on', 'created_by', 'created_at');

revoke execute on function
  homebase_private.calendar_events_guard(),
  homebase_private.calendar_event_changes_guard(),
  homebase_private.calendar_events_became_shared()
from public, anon, authenticated;


-- -----------------------------------------------------------------------------------------------------
-- 4) Tabellenrechte (KEIN delete, Entfernen = deleted_at) und Row Level Security, wie bei tasks und task_completions.
--    Einzelne Tage sieht, wer den Termin sehen darf (die innere Abfrage läuft mit den Regeln von calendar_events).
-- -----------------------------------------------------------------------------------------------------
revoke all on homebase.calendar_events, homebase.calendar_event_changes from public, anon, authenticated;
grant select, insert, update on homebase.calendar_events, homebase.calendar_event_changes to authenticated;
grant all on homebase.calendar_events, homebase.calendar_event_changes to service_role;

alter table homebase.calendar_events enable row level security;
alter table homebase.calendar_event_changes enable row level security;

create policy "calendar_events: lesen" on homebase.calendar_events for select to authenticated
  using ( (select homebase_private.is_household_member(household_id))
          and (visibility = 'household' or created_by = (select auth.uid())) );
create policy "calendar_events: anlegen" on homebase.calendar_events for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "calendar_events: ändern" on homebase.calendar_events for update to authenticated
  using      ( (select homebase_private.can_write(household_id))
               and (visibility = 'household' or created_by = (select auth.uid())) )
  with check ( (select homebase_private.can_write(household_id))
               and (visibility = 'household' or created_by = (select auth.uid())) );

create policy "calendar_event_changes: lesen" on homebase.calendar_event_changes for select to authenticated
  using ( (select homebase_private.is_household_member(household_id))
          and exists (select 1 from homebase.calendar_events e where e.id = calendar_event_changes.event_id) );
create policy "calendar_event_changes: anlegen" on homebase.calendar_event_changes for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid())
               and exists (select 1 from homebase.calendar_events e where e.id = calendar_event_changes.event_id) );
create policy "calendar_event_changes: ändern" on homebase.calendar_event_changes for update to authenticated
  using      ( (select homebase_private.can_write(household_id))
               and exists (select 1 from homebase.calendar_events e where e.id = calendar_event_changes.event_id) )
  with check ( (select homebase_private.can_write(household_id))
               and exists (select 1 from homebase.calendar_events e where e.id = calendar_event_changes.event_id) );


-- -----------------------------------------------------------------------------------------------------
-- 5) Realtime-Signale nur für Gemeinsames. notify_shared_tasks (0016) prüft allein visibility und nimmt den
--    Tabellennamen vom Trigger, passt also unverändert.
-- -----------------------------------------------------------------------------------------------------
create trigger realtime_insert after insert on homebase.calendar_events
  referencing new table as changed_rows for each statement execute function homebase_private.notify_shared_tasks();
create trigger realtime_update after update on homebase.calendar_events
  referencing new table as changed_rows for each statement execute function homebase_private.notify_shared_tasks();
create trigger realtime_insert after insert on homebase.calendar_event_changes
  referencing new table as changed_rows for each statement execute function homebase_private.notify_shared_tasks();
create trigger realtime_update after update on homebase.calendar_event_changes
  referencing new table as changed_rows for each statement execute function homebase_private.notify_shared_tasks();


-- -----------------------------------------------------------------------------------------------------
-- 6) Bundesland für die Feiertage je Haushalt (amtliche Kürzel, leer = keine Feiertage). Weitere Haushalte ändern es
--    über die geprüfte Funktion wie den Namen (0011), der persönliche geht wie bisher über die Sync-Engine.
-- -----------------------------------------------------------------------------------------------------
alter table homebase.households
  add column holiday_region text
    constraint households_bundesland check (holiday_region in
      ('BW', 'BY', 'BE', 'BB', 'HB', 'HH', 'HE', 'MV', 'NI', 'NW', 'RP', 'SL', 'SN', 'ST', 'SH', 'TH'));

create function homebase_private.set_holiday_region(p_id uuid, p_region text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if not homebase_private.is_household_owner(p_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  update homebase.households
     set holiday_region = p_region, updated_at = greatest(now(), updated_at + interval '1 millisecond')
   where id = p_id and deleted_at is null;
end;
$$;

create function homebase.set_holiday_region(p_id uuid, p_region text)
returns void
language sql
security invoker
set search_path = ''
as $$ select homebase_private.set_holiday_region(p_id, p_region); $$;

revoke execute on function homebase_private.set_holiday_region(uuid, text), homebase.set_holiday_region(uuid, text) from public, anon;
grant execute on function homebase_private.set_holiday_region(uuid, text), homebase.set_holiday_region(uuid, text) to authenticated, service_role;


-- -----------------------------------------------------------------------------------------------------
-- 7) Konto löschen (0015 bis 0018) kennt die neuen Tabellen: private Termine werden gelöscht, gemeinsame übergeben.
--    Einzige Änderungen: das dritte „delete“ und die zwei Tabellen in der Liste. „create or replace“ behält die Rechte.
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
      -- Private Aufgaben, Notizen und Termine des Kontos endgültig löschen, nie übergeben (cascade: was daran hängt)
      delete from homebase.tasks
       where household_id = h.household_id and created_by = p_user and visibility = 'private';
      delete from homebase.notes
       where household_id = h.household_id and created_by = p_user and visibility = 'private';
      delete from homebase.calendar_events
       where household_id = h.household_id and created_by = p_user and visibility = 'private';

      -- Bewusst eine feste Liste: Fehlt hier eine neue Tabelle, schlägt das Löschen unten sichtbar fehl.
      -- Tabellen mit privaten Zeilen (visibility) müssen diese hier VORHER löschen, nicht übergeben!
      foreach tbl in array array['household_members', 'categories', 'stores', 'items', 'shopping_lists',
        'shopping_list_entries', 'shopping_priorities', 'storage_locations', 'pantry_stock', 'pantry_minimums',
        'tasks', 'task_completions', 'task_categories', 'notes', 'calendar_events', 'calendar_event_changes'] loop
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

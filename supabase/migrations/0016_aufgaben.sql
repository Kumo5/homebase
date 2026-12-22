-- =====================================================================================================
-- 0016 Aufgaben (Phase 5a)
-- Tabellen tasks (Aufgaben) und task_completions (Historie: wer hat wann erledigt).
-- Konzept: docs/DATENBANK.md Abschnitt 5 („Aufgaben und Putzplan“).
--
-- Entscheidungen (mit dem Nutzer, 2026-12-22):
--   * Erste Tabellen mit "visibility": 'household' = alle im Haushalt, 'private' = nur wer sie angelegt hat.
--   * Zuständig ist höchstens EINE Person. Zuständig und „erledigt von“ zeigen auf die MITGLIEDSCHAFT, nicht auf
--     das Konto: So bleiben sie im selben Haushalt, und nach „Konto löschen“ steht dort „Ehemaliges Mitglied“.
--   * Gäste sehen gemeinsame Aufgaben, ändern und erledigen aber nichts.
--   * Erledigt steht nur in task_completions. Bei Wiederholungen rückt die App tasks.due_on weiter.
--     Feste ID in der App (UUID v5 aus Aufgabe + Fälligkeit): Haken zwei Geräte offline dasselbe ab, entsteht nur
--     eine Zeile. Wieder öffnen = deleted_at.
--   * Gemeinsam → privat geht nicht direkt, denn die Geräte der anderen würden davon nie erfahren. Die App löscht die
--     gemeinsame Zeile mit der Markierung moved_to_private und legt eine private Kopie mit neuer ID an. Der Server
--     sorgt dafür, dass die markierte Zeile endgültig gelöscht bleibt, egal in welcher Reihenfolge die Geräte
--     hochladen und wessen Änderung neuer ist. Normales Löschen (ohne Markierung) lässt sich weiter rückgängig machen.
--   * Privat stellen darf nur, wer die Aufgabe angelegt hat (App und Server). Versucht es jemand anderes, bleibt sie
--     unverändert gemeinsam. Normal löschen dürfen gemeinsame Aufgaben weiterhin alle Mitglieder.
--   * Verworfene Änderungen gelten trotzdem als angenommen (neues updated_at): So bleibt kein Upload hängen, und das
--     Gerät übernimmt beim nächsten Download den echten Stand. Das gilt auch, wenn ein Gerät mit altem Stand für eine
--     gemeinsame Aufgabe 'private' schickt: Das war privat gemeint und darf nicht für alle sichtbar werden.
--   * Privat → gemeinsam geht direkt. Die Erledigt-Einträge werden dabei für den Download der anderen neu gestempelt.
--   * Private Zeilen senden KEIN Realtime-Signal (sonst sähe man, wann jemand etwas Privates ändert).
--     Folge: Eigene andere Geräte bekommen private Änderungen mit dem 60-Sekunden-Takt statt sofort.
--   * Bereiche, „ab Erledigung“ und „reihum“ (Putzplan) kommen mit 0017.
--
-- Geändert wird Bestehendes nur an zwei Stellen: household_members bekommt eine zusätzliche Eindeutigkeit
-- (household_id, id), nötig für die Verweise, und die Funktion delete_account kennt die neuen Tabellen.
-- Alle vorhandenen Daten bleiben unverändert.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Tabellen. Alle Verweise bleiben im SELBEN Haushalt (zusammengesetzte Fremdschlüssel).
-- -----------------------------------------------------------------------------------------------------
alter table homebase.household_members
  add constraint household_members_household_id_id_key unique (household_id, id);

create table homebase.tasks (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  title             text not null check (char_length(title) between 1 and 200),
  notes             text check (char_length(notes) <= 5000),
  due_on            date check (due_on between '2000-01-01' and '2200-12-31'),
  due_time          time,
  -- Teilmenge von iCal-RRULE, z. B. FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,FR. BYMONTHDAY merkt sich den 31.,
  -- damit eine Monatsaufgabe nach dem 28. Februar nicht für immer am 28. hängen bleibt.
  recurrence        text check (
    recurrence ~ '^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;INTERVAL=[1-9][0-9]{0,2})?(;BYDAY=(MO|TU|WE|TH|FR|SA|SU)(,(MO|TU|WE|TH|FR|SA|SU))*)?(;BYMONTHDAY=([1-9]|[12][0-9]|3[01]))?(;UNTIL=[0-9]{8})?$'
    and (recurrence !~ 'BYDAY=' or recurrence ~ '^FREQ=WEEKLY')
    and (recurrence !~ 'BYMONTHDAY=' or recurrence ~ '^FREQ=(MONTHLY|YEARLY)')),
  assigned_to       uuid,
  visibility        text not null default 'household' check (visibility in ('household', 'private')),
  moved_to_private  boolean not null default false,   -- Rest einer Aufgabe, die jemand privat gestellt hat
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  unique (household_id, id),
  foreign key (household_id, assigned_to) references homebase.household_members (household_id, id),
  constraint tasks_uhrzeit_nur_mit_datum      check (due_time is null or due_on is not null),
  constraint tasks_wiederholung_nur_mit_datum check (recurrence is null or due_on is not null),
  constraint tasks_privat_ohne_zustaendig     check (visibility = 'household' or assigned_to is null),
  constraint tasks_verschoben_ist_geloescht   check (not moved_to_private or (visibility = 'household' and deleted_at is not null))
);

create table homebase.task_completions (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  task_id           uuid not null,
  due_on            date,                  -- für welche Fälligkeit (leer bei einmaligen Aufgaben)
  completed_at      timestamptz not null,
  completed_by      uuid not null,         -- Mitgliedschaft
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  foreign key (household_id, task_id)      references homebase.tasks (household_id, id) on delete cascade,
  foreign key (household_id, completed_by) references homebase.household_members (household_id, id)
);


-- -----------------------------------------------------------------------------------------------------
-- 2) Indizes: Sync-Download (household_id, server_updated_at) und Fremdschlüssel
-- -----------------------------------------------------------------------------------------------------
create index tasks_household_sync_idx            on homebase.tasks (household_id, server_updated_at);
create index tasks_created_by_idx                on homebase.tasks (created_by);
create index tasks_assigned_to_idx               on homebase.tasks (household_id, assigned_to);
create index task_completions_household_sync_idx on homebase.task_completions (household_id, server_updated_at);
create index task_completions_created_by_idx     on homebase.task_completions (created_by);
create index task_completions_task_idx           on homebase.task_completions (household_id, task_id);
create index task_completions_completed_by_idx   on homebase.task_completions (household_id, completed_by);


-- -----------------------------------------------------------------------------------------------------
-- 3) Sichtbarkeit und Sync-Trigger. Vor-Trigger laufen nach Namen: tasks_guard vor tasks_sync.
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.tasks_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  sent homebase.tasks := new;
begin
  if tg_op = 'INSERT' then
    -- Gemeinsam angelegt und privat gestellt, bevor sie je hochgeladen war: Inhalt gar nicht erst speichern
    if new.moved_to_private then
      new.title := '–';
      new.notes := null;
      new.due_on := null;
      new.due_time := null;
      new.recurrence := null;
      new.assigned_to := null;
      new.deleted_at := coalesce(new.deleted_at, now());
    end if;
    return new;
  end if;

  -- „Konto löschen“ (0015) muss created_by auch hier übergeben können
  if coalesce((select auth.role()), '') = 'service_role' then
    return new;
  end if;

  if old.moved_to_private
     or (old.visibility = 'household' and new.visibility = 'private')
     -- Privat stellen darf nur, wer die Aufgabe angelegt hat (auch gegen eine alte oder manipulierte App)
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
  return new;
end;
$$;

-- Wird eine private Aufgabe gemeinsam: Erledigt-Einträge neu stempeln (server_updated_at setzt der Sync-Trigger).
-- Sonst lägen sie vor dem Download-Stand der anderen und kämen dort nie an.
create function homebase_private.tasks_became_shared()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update homebase.task_completions c set updated_at = c.updated_at
   where c.household_id = new.household_id and c.task_id = new.id;
  return null;
end;
$$;

create trigger tasks_guard before insert or update on homebase.tasks
  for each row execute function homebase_private.tasks_guard();
create trigger tasks_sync before insert or update on homebase.tasks
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');
create trigger tasks_became_shared after update on homebase.tasks
  for each row when (old.visibility = 'private' and new.visibility = 'household')
  execute function homebase_private.tasks_became_shared();

create trigger task_completions_sync before insert or update on homebase.task_completions
  for each row execute function homebase_private.sync_before_write('household_id', 'task_id', 'due_on', 'created_by', 'created_at');


-- -----------------------------------------------------------------------------------------------------
-- 4) Tabellenrechte: nur angemeldete Nutzer, nur lesen/anlegen/ändern. KEIN delete (Entfernen = deleted_at).
-- -----------------------------------------------------------------------------------------------------
revoke all on homebase.tasks, homebase.task_completions from public, anon, authenticated;
grant select, insert, update on homebase.tasks, homebase.task_completions to authenticated;
grant all on homebase.tasks, homebase.task_completions to service_role;


-- -----------------------------------------------------------------------------------------------------
-- 5) Row Level Security nach der Vorlage (docs/DATENBANK.md, Abschnitt 4), MIT visibility-Teil.
--    Erledigt-Einträge haben keine eigene Sichtbarkeit: Sichtbar ist, wessen Aufgabe man sehen darf. Die innere
--    Abfrage auf tasks läuft mit den Rechten des Aufrufers, also mit den Regeln von tasks.
-- -----------------------------------------------------------------------------------------------------
alter table homebase.tasks enable row level security;
alter table homebase.task_completions enable row level security;

create policy "tasks: lesen" on homebase.tasks for select to authenticated
  using ( (select homebase_private.is_household_member(household_id))
          and (visibility = 'household' or created_by = (select auth.uid())) );
create policy "tasks: anlegen" on homebase.tasks for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "tasks: ändern" on homebase.tasks for update to authenticated
  using      ( (select homebase_private.can_write(household_id))
               and (visibility = 'household' or created_by = (select auth.uid())) )
  with check ( (select homebase_private.can_write(household_id))
               and (visibility = 'household' or created_by = (select auth.uid())) );

create policy "task_completions: lesen" on homebase.task_completions for select to authenticated
  using ( (select homebase_private.is_household_member(household_id))
          and exists (select 1 from homebase.tasks t where t.id = task_completions.task_id) );
create policy "task_completions: anlegen" on homebase.task_completions for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid())
               and exists (select 1 from homebase.tasks t where t.id = task_completions.task_id) );
create policy "task_completions: ändern" on homebase.task_completions for update to authenticated
  using      ( (select homebase_private.can_write(household_id))
               and exists (select 1 from homebase.tasks t where t.id = task_completions.task_id) )
  with check ( (select homebase_private.can_write(household_id))
               and exists (select 1 from homebase.tasks t where t.id = task_completions.task_id) );


-- -----------------------------------------------------------------------------------------------------
-- 6) Realtime-Signale wie in 0013, aber nur für gemeinsame Aufgaben
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.notify_shared_tasks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
begin
  for hid in select distinct r.household_id from changed_rows r where r.visibility = 'household' loop
    perform homebase_private.send_household_signal(hid, tg_table_name);
  end loop;
  return null;
end;
$$;

create function homebase_private.notify_shared_task_completions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
begin
  for hid in select distinct r.household_id from changed_rows r
               join homebase.tasks t on t.id = r.task_id
              where t.visibility = 'household' loop
    perform homebase_private.send_household_signal(hid, tg_table_name);
  end loop;
  return null;
end;
$$;

create trigger realtime_insert after insert on homebase.tasks
  referencing new table as changed_rows for each statement execute function homebase_private.notify_shared_tasks();
create trigger realtime_update after update on homebase.tasks
  referencing new table as changed_rows for each statement execute function homebase_private.notify_shared_tasks();
create trigger realtime_insert after insert on homebase.task_completions
  referencing new table as changed_rows for each statement execute function homebase_private.notify_shared_task_completions();
create trigger realtime_update after update on homebase.task_completions
  referencing new table as changed_rows for each statement execute function homebase_private.notify_shared_task_completions();

revoke execute on function
  homebase_private.tasks_guard(),
  homebase_private.tasks_became_shared(),
  homebase_private.notify_shared_tasks(),
  homebase_private.notify_shared_task_completions()
from public, anon, authenticated;


-- -----------------------------------------------------------------------------------------------------
-- 7) Konto löschen (0015) kennt die neuen Tabellen: private Aufgaben werden gelöscht, gemeinsame übergeben.
--    Sonst ist die Funktion wörtlich dieselbe. „create or replace“ behält ihre Rechte (nur service_role).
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
      -- Private Aufgaben des Kontos endgültig löschen, nie übergeben (cascade: ihre Erledigt-Einträge)
      delete from homebase.tasks
       where household_id = h.household_id and created_by = p_user and visibility = 'private';

      -- Bewusst eine feste Liste: Fehlt hier eine neue Tabelle, schlägt das Löschen unten sichtbar fehl.
      -- Tabellen mit privaten Zeilen (visibility) müssen diese hier VORHER löschen, nicht übergeben!
      foreach tbl in array array['household_members', 'categories', 'stores', 'items', 'shopping_lists',
        'shopping_list_entries', 'shopping_priorities', 'storage_locations', 'pantry_stock', 'pantry_minimums',
        'tasks', 'task_completions'] loop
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

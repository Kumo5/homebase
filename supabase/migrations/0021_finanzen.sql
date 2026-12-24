-- =====================================================================================================
-- 0021 Finanzplaner (Phase 9, Teil 1)
-- Konzept: docs/VISION.md 6.3, docs/DATENBANK.md Abschnitt 5 („Finanzplaner“).
--
-- Entscheidungen (mit dem Nutzer, 2026-12-24):
--   * EINE Tabelle für Einnahmen, Ausgaben (Fixkosten, Abos, einmalige) und Budgets. Budgets und Einmaliges benutzt die App
--     erst in Teil 2; sie stehen schon hier, damit Teil 2 keine eigene Migration braucht.
--   * GÄSTE SEHEN NICHTS davon, auch nichts Gemeinsames. Deshalb prüft hier (anders als bei allen anderen Tabellen) auch die
--     Leseregel can_write, also Eigentümer oder Mitglied. Wer zum Gast wird, kommt auch an die eigenen privaten Einträge in
--     diesem Haushalt nicht mehr heran; sie bleiben gespeichert und sind wieder da, sobald die Person wieder Mitglied ist.
--   * Vorgabe ist „Nur für mich“ (private), auch in der Datenbank.
--   * „Gilt ab“: steps ist eine Liste von Stufen. Jede Stufe sagt, ab welchem Monat welcher Betrag, Rhythmus und
--     Abbuchungstag gilt. Frühere Monate behalten dadurch ihre Zahlen. Beträge in Cent.
--   * Gemeinsam → privat geht wie bisher nur als Umzug (moved_to_private, private Kopie mit neuer ID) und nur durch die
--     Person, die den Eintrag angelegt hat. Der Schutz im Server folgt notes_guard. Unterschied: Der gemeinsame Rest wird
--     geleert, damit auf dem Server keine Beträge liegen bleiben, die jemand privat haben wollte.
--   * Private Einträge senden kein Realtime-Signal. Gemeinsame senden nur dann eins, wenn der Haushalt keine Gäste hat: Gäste
--     hören denselben Kanal und sollen auch nicht erfahren, WANN sich etwas ändert. Mit Gästen kommen Änderungen der
--     anderen über den normalen Abgleich (rund 1 Minute statt sofort).
--
-- Geändert wird Bestehendes nur an EINER Stelle: Die Funktion delete_account kennt die neue Tabelle.
-- Nicht berührt: Haushalte, Mitglieder, Einladungen, Profile, Einkauf, Vorrat, Aufgaben, Putzplan, Notizen, Kalender, Fotos,
-- alle vorhandenen Regeln (RLS) und Trigger. Es wird keine vorhandene Zeile gelesen, geändert oder gelöscht.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Prüfung der Stufen. Beispiel: [{"from":"2026-01-01","cents":1399,"every":1,"due":"2026-01-27"},
--                                   {"from":"2027-01-01","cents":1599,"every":1,"due":"2026-01-27"}]
--    from  = gilt ab (immer der Erste eines Monats, aufsteigend) · cents = Betrag, 0 erlaubt (Gratismonat)
--    every = alle 1, 3, 6 oder 12 Monate · due = irgendein Abbuchungstag, daraus folgen alle anderen; darf fehlen
--    Bei Einmaligem zählt nur der Betrag, das Datum steht in once_on. Budgets haben every = 1 und kein due (regelt die App).
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.valid_finance_steps(p_steps jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  step jsonb;
  prev text := '';
begin
  if jsonb_typeof(p_steps) is distinct from 'array' then
    return false;
  end if;
  if jsonb_array_length(p_steps) not between 1 and 120 then
    return false;
  end if;

  for step in select e.value from jsonb_array_elements(p_steps) with ordinality as e (value, pos) order by e.pos loop
    if jsonb_typeof(step) <> 'object' then
      return false;
    end if;
    if step - array['from', 'cents', 'every', 'due'] <> '{}'::jsonb then
      return false;                                   -- nichts Unbekanntes mitspeichern
    end if;
    if not coalesce(
         jsonb_typeof(step -> 'from') = 'string'
         and step ->> 'from' ~ '^(19|20|21)[0-9]{2}-(0[1-9]|1[0-2])-01$'
         and (step ->> 'from') collate "C" > prev collate "C"
         and jsonb_typeof(step -> 'cents') = 'number'
         and step ->> 'cents' ~ '^(0|[1-9][0-9]{0,8})$'
         and jsonb_typeof(step -> 'every') = 'number'
         and step ->> 'every' in ('1', '3', '6', '12'), false) then
      return false;
    end if;
    if step ->> 'due' is not null then
      if jsonb_typeof(step -> 'due') <> 'string' or step ->> 'due' !~ '^(19|20|21)[0-9]{2}-[0-9]{2}-[0-9]{2}$' then
        return false;
      end if;
      perform (step ->> 'due')::date;                 -- den 31. Februar gibt es nicht
    end if;
    prev := step ->> 'from';
  end loop;
  return true;
exception when invalid_datetime_format or datetime_field_overflow then
  return false;
end;
$$;

revoke execute on function homebase_private.valid_finance_steps(jsonb) from public, anon;
grant execute on function homebase_private.valid_finance_steps(jsonb) to authenticated, service_role;


-- -----------------------------------------------------------------------------------------------------
-- 2) Tabelle und Indizes
-- -----------------------------------------------------------------------------------------------------
create table homebase.finance_entries (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  kind              text not null check (kind in ('income', 'expense', 'budget')),
  title             text not null check (char_length(title) between 1 and 120),
  category          text check (char_length(category) between 1 and 40),   -- frei wählbar, leer = ohne Kategorie
  steps             jsonb not null check (homebase_private.valid_finance_steps(steps)),
  once_on           date check (once_on between '1900-01-01' and '2199-12-31'),    -- gesetzt = einmalig an diesem Tag
  ends_on           date check (ends_on between '1900-01-01' and '2199-12-31'),    -- läuft bis (einschließlich)
  cancel_by         date check (cancel_by between '1900-01-01' and '2199-12-31'),  -- kündbar bis
  notes             text check (char_length(notes) <= 2000),
  visibility        text not null default 'private' check (visibility in ('household', 'private')),
  moved_to_private  boolean not null default false,   -- leerer Rest eines Eintrags, den jemand privat gestellt hat
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  constraint finance_entries_einmalig check (once_on is null or (kind <> 'budget' and ends_on is null and cancel_by is null)),
  constraint finance_entries_budget   check (kind <> 'budget' or category is not null),
  constraint finance_entries_verschoben_ist_geloescht check (not moved_to_private or (visibility = 'household' and deleted_at is not null))
);

create index finance_entries_household_sync_idx on homebase.finance_entries (household_id, server_updated_at);
create index finance_entries_created_by_idx     on homebase.finance_entries (created_by);


-- -----------------------------------------------------------------------------------------------------
-- 3) Schutz für „Nur für mich“ und Sync-Trigger. Vor-Trigger laufen nach Namen: …_guard vor …_sync.
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.finance_entries_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  sent  homebase.finance_entries := new;
  leer  boolean := false;             -- Inhalt entfernen, es bleibt nur „gelöscht“
begin
  if tg_op = 'INSERT' then
    -- Gemeinsam angelegt und privat gestellt, bevor er je hochgeladen war: Inhalt gar nicht erst speichern
    leer := new.moved_to_private;
  else
    -- „Konto löschen“ (0015) muss created_by auch hier übergeben können
    if coalesce((select auth.role()), '') = 'service_role' then
      return new;
    end if;

    if old.moved_to_private
       or (old.visibility = 'household' and new.visibility = 'private')
       -- Privat stellen darf nur, wer den Eintrag angelegt hat (auch gegen eine alte oder manipulierte App)
       or (new.moved_to_private and old.created_by is distinct from (select auth.uid())) then
      -- Änderung verwerfen, aber als angenommen gelten lassen (ältere Fassungen verwirft weiter der Sync-Trigger)
      new := old;
      new.updated_at := sent.updated_at;
    elsif new.moved_to_private then
      -- Privat stellen gewinnt immer, auch gegen eine neuere Änderung.
      -- War die Zeile auf dem Server noch privat (offline gemeinsam und gleich wieder privat), bleibt sie es: nur löschen
      new := old;
      new.moved_to_private := old.visibility = 'household';
      new.deleted_at := coalesce(sent.deleted_at, now());
      new.updated_at := greatest(sent.updated_at, old.updated_at);
      leer := new.moved_to_private;
    end if;
  end if;

  if leer then
    new.kind := 'expense';
    new.title := '–';
    new.category := null;
    new.steps := '[{"from": "2000-01-01", "cents": 0, "every": 1}]';
    new.once_on := null;
    new.ends_on := null;
    new.cancel_by := null;
    new.notes := null;
    new.deleted_at := coalesce(new.deleted_at, now());
  end if;
  return new;
end;
$$;

create trigger finance_entries_guard before insert or update on homebase.finance_entries
  for each row execute function homebase_private.finance_entries_guard();
create trigger finance_entries_sync before insert or update on homebase.finance_entries
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');


-- -----------------------------------------------------------------------------------------------------
-- 4) Tabellenrechte (KEIN delete, Entfernen = deleted_at) und Row Level Security.
--    Überall can_write = nur aktive Eigentümer und Mitglieder. Gäste, Fremde und Ehemalige bekommen keine einzige Zeile.
-- -----------------------------------------------------------------------------------------------------
revoke all on homebase.finance_entries from public, anon, authenticated;
grant select, insert, update on homebase.finance_entries to authenticated;
grant all on homebase.finance_entries to service_role;

alter table homebase.finance_entries enable row level security;

create policy "finance_entries: lesen" on homebase.finance_entries for select to authenticated
  using ( (select homebase_private.can_write(household_id))
          and (visibility = 'household' or created_by = (select auth.uid())) );
create policy "finance_entries: anlegen" on homebase.finance_entries for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "finance_entries: ändern" on homebase.finance_entries for update to authenticated
  using      ( (select homebase_private.can_write(household_id))
               and (visibility = 'household' or created_by = (select auth.uid())) )
  with check ( (select homebase_private.can_write(household_id))
               and (visibility = 'household' or created_by = (select auth.uid())) );


-- -----------------------------------------------------------------------------------------------------
-- 5) Realtime-Signal nur für Gemeinsames und nur in Haushalten ohne Gäste (die hören denselben Kanal)
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.notify_shared_finance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
begin
  for hid in select distinct r.household_id from changed_rows r
              where r.visibility = 'household'
                and not exists (select 1 from homebase.household_members m
                                 where m.household_id = r.household_id and m.role = 'guest' and m.deleted_at is null) loop
    perform homebase_private.send_household_signal(hid, tg_table_name);
  end loop;
  return null;
end;
$$;

create trigger realtime_insert after insert on homebase.finance_entries
  referencing new table as changed_rows for each statement execute function homebase_private.notify_shared_finance();
create trigger realtime_update after update on homebase.finance_entries
  referencing new table as changed_rows for each statement execute function homebase_private.notify_shared_finance();

revoke execute on function
  homebase_private.finance_entries_guard(),
  homebase_private.notify_shared_finance()
from public, anon, authenticated;


-- -----------------------------------------------------------------------------------------------------
-- 6) Konto löschen (0015 bis 0020) kennt die neue Tabelle: private Einträge werden gelöscht, gemeinsame übergeben.
--    Einzige Änderungen: das vierte „delete“ und 'finance_entries' in der Liste. „create or replace“ behält die Rechte.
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
      -- Private Aufgaben, Notizen, Termine und Finanzen des Kontos endgültig löschen, nie übergeben (cascade: was daran hängt)
      delete from homebase.tasks
       where household_id = h.household_id and created_by = p_user and visibility = 'private';
      delete from homebase.notes
       where household_id = h.household_id and created_by = p_user and visibility = 'private';
      delete from homebase.calendar_events
       where household_id = h.household_id and created_by = p_user and visibility = 'private';
      delete from homebase.finance_entries
       where household_id = h.household_id and created_by = p_user and visibility = 'private';

      -- Bewusst eine feste Liste: Fehlt hier eine neue Tabelle, schlägt das Löschen unten sichtbar fehl.
      -- Tabellen mit privaten Zeilen (visibility) müssen diese hier VORHER löschen, nicht übergeben!
      foreach tbl in array array['household_members', 'categories', 'stores', 'items', 'shopping_lists',
        'shopping_list_entries', 'shopping_priorities', 'storage_locations', 'pantry_stock', 'pantry_minimums',
        'tasks', 'task_completions', 'task_categories', 'notes', 'calendar_events', 'calendar_event_changes',
        'finance_entries'] loop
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

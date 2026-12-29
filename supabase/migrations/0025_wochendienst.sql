-- =====================================================================================================
-- 0025: Wochendienst im Putzplan (Block C, docs/VISION.md 6.9)
--   Eine neue Tabelle mit höchstens EINER Zeile je Haushalt: wer in welcher Reihenfolge eine Woche lang dran ist.
--   Wer in einer Woche dran ist, rechnet die App aus Startwoche und Reihenfolge aus. An den Aufgaben wird nichts gespeichert.
--
-- Geändert wird Bestehendes nur an EINER Stelle: Die Funktion delete_account kennt die neue Tabelle.
-- Nicht berührt: alle vorhandenen Tabellen mit ihren Zeilen, Regeln (RLS) und Triggern, alle Konten und Fotos.
-- =====================================================================================================

-- 1) Tabelle ------------------------------------------------------------------------------------------------
create table homebase.cleaning_duty (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  active            boolean not null default true,
  members           uuid[] not null check (cardinality(members) between 1 and 50),   -- Mitgliedschaften in ihrer Reihenfolge
  starts_on         date not null check (extract(isodow from starts_on) = 1 and starts_on between '1900-01-01' and '2199-12-31'),  -- Montag, an dem die erste Person dran ist
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  -- Eine Zeile je Haushalt: Auch zwei Geräte, die ihn offline einschalten, treffen dieselbe Zeile
  constraint cleaning_duty_eine_je_haushalt check (id = household_id)
);

create index cleaning_duty_household_sync_idx on homebase.cleaning_duty (household_id, server_updated_at);
create index cleaning_duty_created_by_idx     on homebase.cleaning_duty (created_by);


-- 2) Nur Mitgliedschaften dieses Haushalts, jede einmal, Reihenfolge bleibt (wie „reihum“ in 0017). Ausgetretene bleiben stehen,
--    damit sich die Wochen der anderen nicht verschieben. Bleibt niemand übrig, lehnt die Tabelle ab.
--    Beim Ändern zählt der gespeicherte Haushalt: Den mitgeschickten verwirft erst danach der Sync-Trigger.
create function homebase_private.cleaning_duty_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.members := coalesce((
    select array_agg(x.id order by x.pos)
      from (select m.id, min(r.pos) as pos
              from unnest(new.members) with ordinality as r (id, pos)
              join homebase.household_members m on m.id = r.id and m.household_id = coalesce(old.household_id, new.household_id)
             group by m.id) x), '{}');
  return new;
end;
$$;

revoke execute on function homebase_private.cleaning_duty_guard() from public, anon, authenticated;


-- 3) Trigger (nach Namen: …_guard vor …_sync), Rechte (KEIN delete) und Row Level Security, alles nach der Vorlage aus 0023 --
create trigger cleaning_duty_guard before insert or update on homebase.cleaning_duty
  for each row execute function homebase_private.cleaning_duty_guard();
create trigger cleaning_duty_sync before insert or update on homebase.cleaning_duty
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');
create trigger realtime_insert after insert on homebase.cleaning_duty
  referencing new table as changed_rows for each statement execute function homebase_private.notify_household_rows();
create trigger realtime_update after update on homebase.cleaning_duty
  referencing new table as changed_rows for each statement execute function homebase_private.notify_household_rows();

revoke all on homebase.cleaning_duty from public, anon, authenticated;
grant select, insert, update on homebase.cleaning_duty to authenticated;
grant all on homebase.cleaning_duty to service_role;

alter table homebase.cleaning_duty enable row level security;

create policy "cleaning_duty: lesen" on homebase.cleaning_duty for select to authenticated
  using ( (select homebase_private.is_household_member(household_id)) );
create policy "cleaning_duty: anlegen" on homebase.cleaning_duty for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "cleaning_duty: ändern" on homebase.cleaning_duty for update to authenticated
  using      ( (select homebase_private.can_write(household_id)) )
  with check ( (select homebase_private.can_write(household_id)) );
create policy "cleaning_duty: zweiter Faktor (zusätzlich)" on homebase.cleaning_duty as restrictive for all to authenticated
  using      ((select homebase_private.require_second_factor()))
  with check ((select homebase_private.require_second_factor()));


-- 4) Konto löschen (zuletzt 0023): einzige Änderung ist der neue Name in der Liste. „create or replace“ behält die Rechte. --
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
        'finance_entries', 'recipes', 'recipe_ingredients', 'meal_plan_entries', 'cleaning_duty'] loop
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

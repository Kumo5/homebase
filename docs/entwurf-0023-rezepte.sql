-- =====================================================================================================
-- ENTWURF 0023 Rezepte und Essensplan (Phase 8). NICHT ANGEWENDET, noch nicht freigegeben.
-- Konzept: docs/VISION.md 6.4. Nach der Freigabe zieht die Datei nach supabase/migrations/0023_rezepte.sql um.
--
--   * Drei neue Tabellen: Rezepte, Zutaten, Essensplan. Alles gemeinsam im Haushalt, ohne „Nur für mich“ (wie Einkauf und
--     Vorrat). Eigene Rezepte gehören in den persönlichen Haushalt. Gäste lesen mit, ändern aber nichts.
--   * Eine Zutat zeigt auf den bekannten Artikel (items). Nur so passen Rezept, Vorrat und Einkaufsliste sicher zusammen.
--   * Bestehendes ändert sich an drei Stellen: items bekommt eine leere Spalte, die Bilder-Regel kennt den Ordner „rezepte“,
--     „Konto löschen“ kennt die neuen Tabellen. Keine vorhandene Zeile wird geändert oder gelöscht.
--   * Neu dazu (Abschnitt 6): eine reine Abfrage für die Serverfunktion, die beim Löschen eines Haushalts dessen Fotos entfernt.
-- =====================================================================================================


-- 1) Tabellen -------------------------------------------------------------------------------------------
create table homebase.recipes (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  title             text not null check (char_length(title) between 1 and 200),
  servings          integer not null check (servings between 1 and 100),       -- dafür gelten die Mengen der Zutaten
  minutes           integer check (minutes between 1 and 10000),               -- Dauer insgesamt
  instructions      text not null default '' check (char_length(instructions) <= 20000),  -- ein Absatz = ein Schritt
  source_url        text check (char_length(source_url) <= 1000 and source_url ~* '^https?://'),
  tags              text[] not null default '{}' check (cardinality(tags) <= 10 and array_position(tags, null) is null
                                                       and char_length(array_to_string(tags, '')) <= 400),
  image_path        text,
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  unique (household_id, id),
  constraint recipes_bild_im_haushalt check (image_path is null or coalesce(homebase_private.storage_household(image_path) = household_id, false))
);

create table homebase.recipe_ingredients (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  recipe_id         uuid not null,
  item_id           uuid not null,                                             -- bekannter Artikel
  quantity          numeric check (quantity > 0 and quantity <= 100000),       -- leer = „etwas“ (Salz)
  unit              text check (char_length(unit) between 1 and 20),           -- auch EL, TL, Prise, Zehe
  note              text check (char_length(note) <= 200),                     -- „fein gehackt“
  section           text check (char_length(section) between 1 and 60),        -- „Für den Teig“
  sort_order        integer not null default 0,
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  foreign key (household_id, recipe_id) references homebase.recipes (household_id, id) on delete cascade,
  foreign key (household_id, item_id)   references homebase.items (household_id, id)
);

create table homebase.meal_plan_entries (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  planned_on        date check (planned_on between '2000-01-01' and '2199-12-31'),  -- leer = vorgemerkt, noch ohne Tag
  slot              text check (slot in ('breakfast', 'lunch', 'dinner', 'snack')),
  recipe_id         uuid,
  title             text check (char_length(title) between 1 and 200),         -- statt Rezept: „Reste“, „Essen gehen“
  servings          integer check (servings between 1 and 100),
  listed_at         timestamptz,                                               -- Zutaten stehen auf der Einkaufsliste
  cooked_at         timestamptz,                                               -- gekocht (Teil 3 zieht dabei auf Wunsch vom Vorrat ab)
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  foreign key (household_id, recipe_id) references homebase.recipes (household_id, id) on delete cascade,
  constraint meal_plan_rezept_oder_text check ((recipe_id is null) <> (title is null)),
  constraint meal_plan_portionen        check (recipe_id is null or servings is not null),
  constraint meal_plan_tag_und_mahlzeit check ((planned_on is null) = (slot is null))
);

-- „Haben wir immer da“ (Salz, Öl): kommt nie von selbst auf die Liste. Leer = nein.
alter table homebase.items add column is_staple boolean;


-- 2) Indizes: Sync-Download und Fremdschlüssel -----------------------------------------------------------
create index recipes_household_sync_idx            on homebase.recipes (household_id, server_updated_at);
create index recipes_created_by_idx                on homebase.recipes (created_by);
create index recipe_ingredients_household_sync_idx on homebase.recipe_ingredients (household_id, server_updated_at);
create index recipe_ingredients_created_by_idx     on homebase.recipe_ingredients (created_by);
create index recipe_ingredients_recipe_idx         on homebase.recipe_ingredients (household_id, recipe_id);
create index recipe_ingredients_item_idx           on homebase.recipe_ingredients (household_id, item_id);
create index meal_plan_entries_household_sync_idx  on homebase.meal_plan_entries (household_id, server_updated_at);
create index meal_plan_entries_created_by_idx      on homebase.meal_plan_entries (created_by);
create index meal_plan_entries_recipe_idx          on homebase.meal_plan_entries (household_id, recipe_id);


-- 3) Trigger, Rechte (KEIN delete) und Row Level Security, auch die Regel für den zweiten Faktor aus 0022 --
do $$
declare
  tbl text;
begin
  foreach tbl in array array['recipes', 'recipe_ingredients', 'meal_plan_entries'] loop
    execute format('create trigger %I before insert or update on homebase.%I for each row
                    execute function homebase_private.sync_before_write(''household_id'', ''created_by'', ''created_at'')', tbl || '_sync', tbl);
    execute format('create trigger realtime_insert after insert on homebase.%I referencing new table as changed_rows
                    for each statement execute function homebase_private.notify_household_rows()', tbl);
    execute format('create trigger realtime_update after update on homebase.%I referencing new table as changed_rows
                    for each statement execute function homebase_private.notify_household_rows()', tbl);

    execute format('revoke all on homebase.%I from public, anon, authenticated', tbl);
    execute format('grant select, insert, update on homebase.%I to authenticated', tbl);
    execute format('grant all on homebase.%I to service_role', tbl);
    execute format('alter table homebase.%I enable row level security', tbl);

    execute format('create policy %I on homebase.%I for select to authenticated
                      using ( (select homebase_private.is_household_member(household_id)) )', tbl || ': lesen', tbl);
    execute format('create policy %I on homebase.%I for insert to authenticated
                      with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) )', tbl || ': anlegen', tbl);
    execute format('create policy %I on homebase.%I for update to authenticated
                      using ( (select homebase_private.can_write(household_id)) )
                      with check ( (select homebase_private.can_write(household_id)) )', tbl || ': ändern', tbl);
    execute format('create policy %I on homebase.%I as restrictive for all to authenticated
                      using ((select homebase_private.require_second_factor()))
                      with check ((select homebase_private.require_second_factor()))', tbl || ': zweiter Faktor (zusätzlich)', tbl);
  end loop;
end $$;


-- 4) Fotos: neben „einkauf“ und „vorrat“ auch der Ordner „rezepte“. Alles andere an der Funktion bleibt gleich. --
create or replace function homebase_private.storage_household(path text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(einkauf|vorrat|rezepte)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$'
    then left(path, 36)::uuid
  end;
$$;


-- 5) Konto löschen (zuletzt 0021): einzige Änderung sind die drei neuen Namen in der Liste. ------------------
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
        'finance_entries', 'recipes', 'recipe_ingredients', 'meal_plan_entries'] loop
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


-- 6) Haushalt löschen: Fotos wirklich entfernen (alle Ordner, nicht nur Rezepte). ------------------------------
-- Bisher wird ein gelöschter Haushalt nur markiert, seine Dateien blieben im Speicher liegen. SQL allein darf Dateien nicht
-- löschen, das macht die Serverfunktion homebase-clean-household. Diese Funktion sagt ihr nur, welche es sind, und auch das
-- nur, wenn der Haushalt schon gelöscht ist und die Person dabei Eigentümer war. Sie selbst ändert nichts.
create function homebase_private.household_deletion_files(p_id uuid, p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Wer erst danach oder schon vorher ausgeschieden ist, hat einen anderen Zeitpunkt als der Haushalt
  if not exists (select 1 from homebase.households h
                   join homebase.household_members m on m.household_id = h.id
                  where h.id = p_id and h.deleted_at is not null
                    and m.user_id = p_user and m.role = 'owner' and m.deleted_at = h.deleted_at) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(o.name), '[]')
      from storage.objects o
     where o.bucket_id = 'homebase-files' and split_part(o.name, '/', 1) = p_id::text
  );
end;
$$;

create function homebase.household_deletion_files(p_id uuid, p_user uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select homebase_private.household_deletion_files(p_id, p_user); $$;

revoke execute on function homebase_private.household_deletion_files(uuid, uuid), homebase.household_deletion_files(uuid, uuid)
  from public, anon, authenticated;
grant execute on function homebase_private.household_deletion_files(uuid, uuid), homebase.household_deletion_files(uuid, uuid)
  to service_role;

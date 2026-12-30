-- =====================================================================================================
-- 0027: Rezepte von einer Webseite holen und Video-Link (Block G, docs/VISION.md 6.4a)
--   1) Rezepte bekommen eine Spalte für den Video-Link. Vorhandene Rezepte bleiben ohne Video, keine Zeile wird geändert.
--   2) Eine Funktion, die nur der Server aufrufen kann: Darf diese Person importieren, und wie oft noch?
--
-- Geändert wird Bestehendes nur an EINER Stelle: „Konto löschen“ entfernt auch die gezählten Importe der Person.
-- Gezählt wird in der vorhandenen Tabelle invitation_attempts mit eigenem Schlüssel „import:<person>“. Die Grenzen der Einladungen zählen
-- nur „user:<person>“ und „ip:…“, beides stört sich also nicht. Gespeichert werden nur Person und Zeitpunkt, nie der Link.
-- Nicht berührt: alle anderen Tabellen, alle vorhandenen Rezepte, Konten und Fotos, alle Regeln (RLS) und Trigger.
-- =====================================================================================================

-- 1) Video-Link: wie die Quelle nur http/https, höchstens 1000 Zeichen ------------------------------------------
alter table homebase.recipes
  add column video_url text
  constraint recipes_video_gueltig check (char_length(video_url) <= 1000 and video_url ~* '^https?://');


-- 2) Import erlauben und zählen, VOR dem Abruf. true = darf, false = Grenze erreicht ----------------------------
create function homebase_private.begin_recipe_import(p_household uuid, p_user uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  k text := 'import:' || p_user::text;
begin
  -- Wie can_write, nur mit übergebener Person: Der Server fragt für sie, auth.uid() ist hier leer
  if not exists (select 1 from homebase.household_members m
                   join homebase.households h on h.id = m.household_id and h.deleted_at is null
                  where m.household_id = p_household and m.user_id = p_user and m.deleted_at is null
                    and m.role in ('owner', 'member')) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- Gleichzeitige Aufrufe derselben Person nacheinander, sonst kämen mehrere an der Grenze vorbei
  perform pg_advisory_xact_lock(hashtextextended('homebase:' || k, 0));
  delete from homebase_private.invitation_attempts where key like 'import:%' and at < now() - interval '1 day';
  if (select count(*) filter (where a.at > now() - interval '1 hour') >= 20 or count(*) >= 60
        from homebase_private.invitation_attempts a where a.key = k) then
    return false;
  end if;
  insert into homebase_private.invitation_attempts (key, failed) values (k, false);
  return true;
end;
$$;

create function homebase.begin_recipe_import(p_household uuid, p_user uuid)
returns boolean language sql volatile security invoker set search_path = ''
as $$ select homebase_private.begin_recipe_import(p_household, p_user); $$;

revoke execute on function homebase_private.begin_recipe_import(uuid, uuid), homebase.begin_recipe_import(uuid, uuid)
  from public, anon, authenticated;
grant execute on function homebase_private.begin_recipe_import(uuid, uuid), homebase.begin_recipe_import(uuid, uuid)
  to service_role;


-- 3) Konto löschen (zuletzt 0025): einzige Änderung ist die vorletzte Löschzeile, sie kennt auch „import:“. ------
--    „create or replace“ behält die Rechte.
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

  delete from homebase_private.invitation_attempts where key in ('user:' || p_user::text, 'import:' || p_user::text);
  -- cascade: Profil und Sitzungen. Verweist noch etwas auf das Konto, bricht hier ALLES ab.
  delete from auth.users where id = p_user;
  return files;
end;
$$;

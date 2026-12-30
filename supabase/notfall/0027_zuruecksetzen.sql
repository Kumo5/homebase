-- Rückweg zu 0027 (Rezept-Import und Video-Link). NUR im Notfall und nach Rücksprache: Alle Video-Links der Rezepte gehen verloren.
-- Reihenfolge: ZUERST die vorige Fassung der App veröffentlichen, dann dieses SQL. Die neue schickt „video_url“ mit, ohne die Spalte ließen
-- sich Rezepte nicht mehr hochladen. Danach die Serverfunktion homebase-import-recipe im Dashboard löschen, sie meldet sonst nur Fehler.
-- Rezepte, Zutaten, Wochenplan und Fotos bleiben unverändert.
begin;
drop function homebase.begin_recipe_import(uuid, uuid);
drop function homebase_private.begin_recipe_import(uuid, uuid);
delete from homebase_private.invitation_attempts where key like 'import:%';
alter table homebase.recipes drop column video_url;
-- „Konto löschen“ genau wie in 0025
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
commit;

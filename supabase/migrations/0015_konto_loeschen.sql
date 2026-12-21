-- =====================================================================================================
-- 0015_konto_loeschen (Phase 7e)
--
-- Konto löschen: Persönlicher Haushalt und Haushalte ohne andere Mitglieder verschwinden endgültig.
-- Gemeinsame Haushalte bleiben mit allen Einträgen und Fotos; das Konto wird dort zu „Ehemaliges Mitglied“.
-- Sperre: Wer irgendwo einziger Eigentümer ist, während andere noch Mitglied sind, kann nicht löschen.
--
-- Das Löschen ruft nur die Serverfunktion homebase-delete-account auf (service_role), nachdem sie Anmeldung
-- und Passwort geprüft hat. Es läuft in EINER Transaktion: ganz oder gar nicht.
-- Für angemeldete Nutzer gibt es nur die Übersicht über das eigene Konto (liest nur).
--
-- Die Migration selbst ändert und löscht keine vorhandenen Daten. Geändert werden nur household_members
-- (user_id darf leer sein, eine neue leere Spalte) und ein Trigger an shopping_list_entries.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Ehemalige Mitglieder: Die Zeile bleibt ohne Konto und ohne Namen stehen, damit die Geräte der
--    anderen vom Ausscheiden erfahren. account_deleted_at unterscheidet „Konto gelöscht, war bis dahin
--    dabei“ (Anzeige „Ehemaliges Mitglied“) von früher Ausgetretenen/Entfernten (werden nicht angezeigt).
-- -----------------------------------------------------------------------------------------------------
alter table homebase.household_members
  alter column user_id drop not null,
  add column account_deleted_at timestamptz,
  add constraint household_members_ohne_konto_beendet check (user_id is not null or deleted_at is not null);


-- -----------------------------------------------------------------------------------------------------
-- 2) Verspätete Uploads: Ein Gerät, das offline war, kennt „abgehakt von“ noch mit dem gelöschten Konto.
--    Ohne diesen Trigger würde der Fremdschlüssel den Upload ablehnen und die Änderung hinge fest.
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.clear_deleted_checked_by()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.checked_by is not null and not exists (select 1 from auth.users u where u.id = new.checked_by) then
    new.checked_by := null;
  end if;
  return new;
end;
$$;
revoke execute on function homebase_private.clear_deleted_checked_by() from public, anon, authenticated;

create trigger clear_deleted_checked_by
  before insert or update of checked_by on homebase.shopping_list_entries
  for each row execute function homebase_private.clear_deleted_checked_by();


-- -----------------------------------------------------------------------------------------------------
-- 3) Was passiert mit welchem Haushalt? (eine Stelle für Übersicht, Dateiliste und Löschen)
--    delete  = verschwindet samt Inhalt    keep = bleibt für die anderen    blocked = erst Eigentum übergeben
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.account_households(p_user uuid)
returns table (household_id uuid, household_name text, ended boolean, action text)
language sql
stable
security definer
set search_path = ''
as $$
  select h.id, h.name, h.deleted_at is not null,
    case
      when h.id = extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989'::uuid, p_user::text || ':personal')
        then 'delete'
      -- kein anderes Konto hatte je damit zu tun (oder alle sind schon gelöscht)
      when o.accounts = 0 then 'delete'
      -- allein übrig
      when h.deleted_at is null and me.active and o.active = 0 then 'delete'
      -- schon früher gelöschter Haushalt, dessen einziger Eigentümer dieses Konto war
      when h.deleted_at is not null and me.is_owner and o.owners = 0 then 'delete'
      when h.deleted_at is null and me.active and me.is_owner and o.active_owners = 0 then 'blocked'
      else 'keep'
    end
  from homebase.households h
  cross join lateral (
    select coalesce(bool_or(m.deleted_at is null), false) as active,
           coalesce(bool_or(m.role = 'owner'), false)     as is_owner,
           count(*)                                       as found
      from homebase.household_members m
     where m.household_id = h.id and m.user_id = p_user
  ) me
  cross join lateral (
    select count(*)                                                             as accounts,
           count(*) filter (where m.role = 'owner')                             as owners,
           count(*) filter (where m.deleted_at is null)                         as active,
           count(*) filter (where m.deleted_at is null and m.role = 'owner')    as active_owners
      from homebase.household_members m
     where m.household_id = h.id and m.user_id <> p_user
  ) o
  where h.created_by = p_user or me.found > 0;
$$;


-- -----------------------------------------------------------------------------------------------------
-- 4) Übersicht für den Dialog in der App (nur das eigene Konto, liest nur)
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.account_deletion_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'delete',  coalesce(jsonb_agg(x.household_name order by x.household_name) filter (where x.action = 'delete'),  '[]'),
      'keep',    coalesce(jsonb_agg(x.household_name order by x.household_name) filter (where x.action = 'keep'),    '[]'),
      'blocked', coalesce(jsonb_agg(x.household_name order by x.household_name) filter (where x.action = 'blocked'), '[]'))
    from homebase_private.account_households((select auth.uid())) x
    where not x.ended
      -- Haushalte, aus denen man schon ausgetreten ist, gehören nicht in die Übersicht
      and (x.action <> 'keep' or homebase_private.is_household_member(x.household_id))
  );
end;
$$;


-- -----------------------------------------------------------------------------------------------------
-- 5) Dateien der Haushalte, die verschwinden (die Serverfunktion löscht sie über die Storage-Schnittstelle)
--    Fotos in Haushalten, die bleiben, sind NICHT dabei. Ist das Löschen gesperrt: Fehler statt Liste.
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.account_deletion_files(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from homebase_private.account_households(p_user) x where x.action = 'blocked') then
    raise exception 'last_owner' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(o.name), '[]')
      from storage.objects o
     where o.bucket_id = 'homebase-files'
       and split_part(o.name, '/', 1) in
           (select x.household_id::text from homebase_private.account_households(p_user) x where x.action = 'delete')
  );
end;
$$;


-- -----------------------------------------------------------------------------------------------------
-- 6) Konto löschen. Rückgabe: Dateien, die trotzdem noch da sind (z. B. eben erst hochgeladen).
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.delete_account(p_user uuid)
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
      -- Bewusst eine feste Liste: Fehlt hier eine neue Tabelle, schlägt das Löschen unten sichtbar fehl.
      -- Tabellen mit privaten Zeilen (visibility) müssen diese hier löschen, nicht übergeben!
      foreach tbl in array array['household_members', 'categories', 'stores', 'items', 'shopping_lists',
        'shopping_list_entries', 'shopping_priorities', 'storage_locations', 'pantry_stock', 'pantry_minimums'] loop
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


-- -----------------------------------------------------------------------------------------------------
-- 7) Aufrufer für die Schnittstelle und Rechte
-- -----------------------------------------------------------------------------------------------------
create function homebase.account_deletion_overview()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select homebase_private.account_deletion_overview(); $$;

create function homebase.account_deletion_files(p_user uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select homebase_private.account_deletion_files(p_user); $$;

create function homebase.delete_account(p_user uuid)
returns jsonb language sql volatile security invoker set search_path = ''
as $$ select homebase_private.delete_account(p_user); $$;

revoke execute on function
  homebase_private.account_households(uuid),
  homebase_private.account_deletion_overview(),
  homebase_private.account_deletion_files(uuid),
  homebase_private.delete_account(uuid),
  homebase.account_deletion_overview(),
  homebase.account_deletion_files(uuid),
  homebase.delete_account(uuid)
from public, anon, authenticated;

grant execute on function homebase_private.account_deletion_overview(), homebase.account_deletion_overview()
  to authenticated;
grant execute on function
  homebase_private.account_deletion_files(uuid), homebase.account_deletion_files(uuid),
  homebase_private.delete_account(uuid),         homebase.delete_account(uuid)
  to service_role;

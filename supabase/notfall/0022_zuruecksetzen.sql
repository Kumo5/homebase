-- =====================================================================================================
-- NOTFALL zu 0022_zwei_faktor: setzt den Server auf den Stand davor zurück
--
-- Nur verwenden, wenn nach dem Anwenden von 0022 jemand ausgesperrt ist und es anders nicht geht. Betrifft es nur
-- EINE Person (z. B. Handy verloren), reicht es, ihren zweiten Faktor im Supabase-Dashboard zu entfernen.
--
-- Ausführen: Supabase-Dashboard → SQL Editor → alles einfügen → Run. Ganz oder gar nicht (eine Transaktion).
--             Der Editor warnt vermutlich vor „destructive operation“ (wegen drop). Das ist hier gewollt.
-- Wirkung: Die Datenbank verlangt den Code nicht mehr. Wirkt sofort für alle.
-- NUR GÜLTIG, solange 0022 die letzte Migration ist. Danach (oder wenn dieses Skript mit einem Fehler abbricht) hilft
-- diese kurze Fassung. Sie schaltet nur die Prüfung ab und ist unabhängig von neueren Tabellen:
--
--   create or replace function homebase_private.second_factor_ok()
--   returns boolean language sql stable security definer set search_path = '' as $$ select true $$;
--
-- Ist die App mit „Zwei-Faktor einrichten“ schon veröffentlicht, fragen App und „Konto löschen“ trotzdem nach dem Code.
-- Dann zusätzlich den zweiten Faktor der betroffenen Person im Dashboard entfernen.
-- Unberührt: alle Daten, Konten, Haushalte, Fotos und die eingerichteten Faktoren selbst.
-- Danach: 0022 steht weiter in der Liste der Migrationen. Für einen neuen Anlauf eine neue Migration anlegen.
-- =====================================================================================================
begin;

-- 1) Die zusätzlichen Regeln entfernen (20 Tabellen und Fotos)
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'households', 'household_members', 'household_invitations', 'profiles',
    'categories', 'stores', 'items', 'shopping_lists', 'shopping_list_entries', 'shopping_priorities',
    'storage_locations', 'pantry_stock', 'pantry_minimums',
    'tasks', 'task_completions', 'task_categories',
    'notes', 'calendar_events', 'calendar_event_changes', 'finance_entries'
  ] loop
    execute format('drop policy if exists %I on homebase.%I', tbl || ': zweiter Faktor (zusätzlich)', tbl);
  end loop;
end $$;
drop policy if exists "homebase-files: zweiter Faktor (zusätzlich)" on storage.objects;

-- 2) Signale wie in 0013
create or replace function homebase_private.can_listen(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_topic is null
     or p_topic !~ '^homebase:household:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return homebase_private.is_household_member(substr(p_topic, 20)::uuid);
end;
$$;

-- 3) Die 12 Funktionen der App wie vorher
create or replace function homebase.accept_invitation(p_code text, p_display_name text)
returns jsonb language sql set search_path = ''
as $$ select homebase_private.accept_invitation(p_code, p_display_name); $$;

create or replace function homebase.account_deletion_overview()
returns jsonb language sql stable set search_path = ''
as $$ select homebase_private.account_deletion_overview(); $$;

create or replace function homebase.create_household(p_id uuid, p_name text)
returns uuid language sql set search_path = ''
as $$ select homebase_private.create_household(p_id, p_name); $$;

create or replace function homebase.create_invitation(p_household_id uuid, p_role homebase.household_role, p_days integer, p_label text)
returns jsonb language sql set search_path = ''
as $$ select homebase_private.create_invitation(p_household_id, p_role, p_days, p_label); $$;

create or replace function homebase.delete_household(p_id uuid)
returns void language sql set search_path = ''
as $$ select homebase_private.delete_household(p_id); $$;

create or replace function homebase.leave_household(p_household_id uuid)
returns void language sql set search_path = ''
as $$ select homebase_private.leave_household(p_household_id); $$;

create or replace function homebase.remove_member(p_member_id uuid)
returns void language sql set search_path = ''
as $$ select homebase_private.remove_member(p_member_id); $$;

create or replace function homebase.rename_household(p_id uuid, p_name text)
returns void language sql set search_path = ''
as $$ select homebase_private.rename_household(p_id, p_name); $$;

create or replace function homebase.revoke_invitation(p_id uuid)
returns void language sql set search_path = ''
as $$ select homebase_private.revoke_invitation(p_id); $$;

create or replace function homebase.set_display_name(p_household_id uuid, p_name text)
returns void language sql set search_path = ''
as $$ select homebase_private.set_display_name(p_household_id, p_name); $$;

create or replace function homebase.set_holiday_region(p_id uuid, p_region text)
returns void language sql set search_path = ''
as $$ select homebase_private.set_holiday_region(p_id, p_region); $$;

create or replace function homebase.set_member_role(p_member_id uuid, p_role homebase.household_role)
returns void language sql set search_path = ''
as $$ select homebase_private.set_member_role(p_member_id, p_role); $$;

-- 4) Die beiden Prüfungen, jetzt unbenutzt
drop function if exists homebase_private.require_second_factor();
drop function if exists homebase_private.second_factor_ok();

commit;

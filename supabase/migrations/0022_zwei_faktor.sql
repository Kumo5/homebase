-- =====================================================================================================
-- 0022_zwei_faktor: Zwei-Faktor-Anmeldung auf dem Server durchsetzen
--
-- Freiwillig je Konto. Wer im Projekt „meine-apps“ eine Authenticator-App bestätigt hat (Konten gelten für alle Apps), kommt nur noch mit einer Sitzung an
-- Daten, bei deren Anmeldung auch der Code eingegeben wurde (Supabase nennt das „aal2“).
-- Für Konten ohne bestätigten zweiten Faktor ändert sich nichts.
--
-- Fehlt der Code, antworten Tabellen und Funktionen mit einem klaren Fehler (HTTP 401, 'second_factor_required'),
-- sobald es eine passende Zeile gibt oder etwas geschrieben werden soll. Eine leere Antwort heißt also weiterhin
-- „nichts Passendes da“, nie „kein Zugriff“. Änderungen warten auf dem Gerät weiter (die App behandelt 401 schon
-- heute wie eine abgelaufene Sitzung). Fotos: ohne Code nicht sichtbar, Hochladen wird abgelehnt.
--
-- Reihenfolge: Erst diese Migration und die neue Fassung von homebase-delete-account, dann die App mit „Einrichten“.
--
-- Unberührt: alle vorhandenen Zeilen, Konten, Haushalte und Dateien, alle bisherigen Regeln (die neuen gelten
-- zusätzlich), andere Apps im Projekt, andere Speicher-Buckets.
-- =====================================================================================================

-- 1) Darf diese Sitzung an die Daten? Zählt nur bestätigte Faktoren, ein abgebrochenes Einrichten sperrt niemanden aus.
--    Übrig gebliebene Ersatzcodes allein zählen nicht: Wird die Authenticator-App entfernt, genügt wieder das Passwort
create function homebase_private.second_factor_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = (select auth.uid()) and f.status = 'verified' and f.factor_type <> 'recovery_code'
      );
$$;

-- 2) Dasselbe, aber mit klarem Fehler. PostgREST macht aus 'PT401' die Antwort HTTP 401
create function homebase_private.require_second_factor()
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  if not homebase_private.second_factor_ok() then
    raise exception 'second_factor_required' using errcode = 'PT401';
  end if;
  return true;
end;
$$;

revoke execute on function homebase_private.second_factor_ok(), homebase_private.require_second_factor() from public, anon;
grant execute on function homebase_private.second_factor_ok(), homebase_private.require_second_factor() to authenticated, service_role;

-- 3) Alle 20 Tabellen: eine zusätzliche Regel für Lesen, Anlegen und Ändern („restrictive“ = UND-Verknüpfung)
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
    execute format(
      'create policy %I on homebase.%I as restrictive for all to authenticated
         using ((select homebase_private.require_second_factor()))
         with check ((select homebase_private.require_second_factor()))',
      tbl || ': zweiter Faktor (zusätzlich)', tbl);
  end loop;
end $$;

-- 4) Fotos: nur unser Bucket, alle anderen bleiben, wie sie sind
create policy "homebase-files: zweiter Faktor (zusätzlich)"
  on storage.objects
  as restrictive
  for all
  to authenticated
  using (bucket_id <> 'homebase-files' or (select homebase_private.second_factor_ok()))
  with check (bucket_id <> 'homebase-files' or (select homebase_private.second_factor_ok()));

-- 5) Signale (Realtime): wie 0013, dazu die letzte Zeile mit second_factor_ok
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
  return homebase_private.is_household_member(substr(p_topic, 20)::uuid)
     and homebase_private.second_factor_ok();
end;
$$;

-- 6) Die 12 Funktionen, die die App aufruft: erst prüfen, dann wie bisher. Rechte bleiben durch „or replace“ erhalten
create or replace function homebase.accept_invitation(p_code text, p_display_name text)
returns jsonb language sql set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.accept_invitation(p_code, p_display_name); $$;

create or replace function homebase.account_deletion_overview()
returns jsonb language sql stable set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.account_deletion_overview(); $$;

create or replace function homebase.create_household(p_id uuid, p_name text)
returns uuid language sql set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.create_household(p_id, p_name); $$;

create or replace function homebase.create_invitation(p_household_id uuid, p_role homebase.household_role, p_days integer, p_label text)
returns jsonb language sql set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.create_invitation(p_household_id, p_role, p_days, p_label); $$;

create or replace function homebase.delete_household(p_id uuid)
returns void language sql set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.delete_household(p_id); $$;

create or replace function homebase.leave_household(p_household_id uuid)
returns void language sql set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.leave_household(p_household_id); $$;

create or replace function homebase.remove_member(p_member_id uuid)
returns void language sql set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.remove_member(p_member_id); $$;

create or replace function homebase.rename_household(p_id uuid, p_name text)
returns void language sql set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.rename_household(p_id, p_name); $$;

create or replace function homebase.revoke_invitation(p_id uuid)
returns void language sql set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.revoke_invitation(p_id); $$;

create or replace function homebase.set_display_name(p_household_id uuid, p_name text)
returns void language sql set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.set_display_name(p_household_id, p_name); $$;

create or replace function homebase.set_holiday_region(p_id uuid, p_region text)
returns void language sql set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.set_holiday_region(p_id, p_region); $$;

create or replace function homebase.set_member_role(p_member_id uuid, p_role homebase.household_role)
returns void language sql set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.set_member_role(p_member_id, p_role); $$;

-- =====================================================================================================
-- 0013_realtime (Phase 7d): Änderungen anderer erscheinen sofort
--
-- Prinzip (docs/SYNC.md 9): Realtime ist nur ein ANSTOSS. Die Datenbank schickt nach jeder Änderung ein
-- kurzes Signal „in Haushalt X hat sich in Tabelle Y etwas geändert“. Die App startet daraufhin ihren
-- normalen Sync-Lauf. Die Daten selbst laufen weiter nur über die Sync-Engine (RLS, Konflikte, Offline).
--
--   1) Signal: Nach jedem INSERT/UPDATE-Befehl auf einer Haushalts-Tabelle sendet ein Trigger je betroffenem
--      Haushalt EINE Nachricht (Supabase Realtime „Broadcast“, privater Kanal):
--        Kanal  homebase:household:<household_id>
--        Event  changed
--        Inhalt {"t": "<tabelle>", "s": "<session_id des Absenders>"}
--      Keine Zeilendaten, keine Namen: Über den Kanal kann nichts Privates nach außen gelangen. Die session_id
--      lässt das sendende Gerät sein eigenes Echo überspringen (andere Geräte desselben Kontos haben eine
--      andere Sitzung und bekommen das Signal). Ein Upload von 50 Zeilen ergibt eine Nachricht, nicht 50.
--      Löschen ist bei uns ein UPDATE (deleted_at), echte DELETEs gibt es nicht.
--   2) Empfangen: Lesen dürfen nur aktive Mitglieder des Haushalts (Policy auf realtime.messages, geprüft
--      beim Betreten des Kanals). Senden dürfen Clients gar nicht (keine INSERT-Policy); nur die Trigger.
--      Die Policy gilt nur für Kanäle mit dem Präfix „homebase:household:“. Andere Apps im Projekt
--      „meine-apps“ sind davon unberührt (sie bekommen dadurch keine Rechte und verlieren keine).
--   3) Tabellen: households, household_members, categories, stores, items, shopping_lists,
--      shopping_list_entries, shopping_priorities, storage_locations, pantry_stock, pantry_minimums.
--      Nicht: profiles (gehört einer Person, kein Haushalt), household_invitations (nicht synchronisiert).
--   Für spätere Tabellen mit visibility = 'private': private Zeilen dürfen kein Signal an den Haushalt
--   senden (sonst sähe man, WANN jemand etwas Privates ändert). Das regelt die jeweilige Migration.
--
-- Keine Änderung an Tabellen, Spalten, Daten oder bestehenden Policies. Keine Tabelle kommt in die
-- Publikation „supabase_realtime“ (wir nutzen Broadcast, nicht „Postgres Changes“).
-- Unberührt: alle Inhalte, profiles, household_invitations, Storage, Einladungs-Funktionen.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Darf das angemeldete Konto diesen Kanal hören?
--    Nur „homebase:household:<uuid>“ und nur als aktives Mitglied. Alles andere: nein (kein Fehler).
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.can_listen(p_topic text)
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

revoke execute on function homebase_private.can_listen(text) from public, anon;
grant execute on function homebase_private.can_listen(text) to authenticated;

create policy "homebase: Mitglieder empfangen Signale ihres Haushalts"
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and (select homebase_private.can_listen(realtime.topic()))
  );


-- -----------------------------------------------------------------------------------------------------
-- 2) Signal senden: eine Nachricht je Haushalt und Befehl
--    send_household_signal ist die einzige Stelle, die realtime.send aufruft (Inhalt an einer Stelle; der
--    Rechte-Test kann sie in seiner zurückgenommenen Transaktion durch einen Mitschreiber ersetzen).
--    realtime.send ergänzt selbst eine zufällige Nachrichten-ID („id“), sonst nichts.
--    Hinweis: Die Tagesablagen (Partitionen) von realtime.messages legt der Realtime-Dienst an, sobald zum
--    ersten Mal eine App verbunden ist. Vorher geht ein Signal ins Leere (nur eine Warnung im Log); das
--    Speichern selbst klappt immer, weil realtime.send Fehler abfängt.
--    Zwei Funktionen, weil households die Haushalts-ID in „id“ trägt, alle anderen in „household_id“.
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.send_household_signal(p_household_id uuid, p_table text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('t', p_table, 's', auth.jwt() ->> 'session_id'),
    'changed',
    'homebase:household:' || p_household_id::text,
    true
  );
end;
$$;

create function homebase_private.notify_household_rows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
begin
  for hid in select distinct household_id from changed_rows loop
    perform homebase_private.send_household_signal(hid, tg_table_name);
  end loop;
  return null;
end;
$$;

create function homebase_private.notify_households()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hid uuid;
begin
  for hid in select distinct id from changed_rows loop
    perform homebase_private.send_household_signal(hid, tg_table_name);
  end loop;
  return null;
end;
$$;

revoke execute on function homebase_private.send_household_signal(uuid, text) from public, anon, authenticated;
revoke execute on function homebase_private.notify_household_rows() from public, anon, authenticated;
revoke execute on function homebase_private.notify_households() from public, anon, authenticated;


-- -----------------------------------------------------------------------------------------------------
-- 3) Trigger (je Tabelle einer für INSERT und einer für UPDATE: Postgres erlaubt Übergangstabellen nur
--    bei Triggern mit genau einem Ereignis). Upserts der Sync-Engine lösen beide aus; leere Übergangs-
--    tabellen senden nichts.
-- -----------------------------------------------------------------------------------------------------
create trigger realtime_insert after insert on homebase.households
  referencing new table as changed_rows for each statement execute function homebase_private.notify_households();
create trigger realtime_update after update on homebase.households
  referencing new table as changed_rows for each statement execute function homebase_private.notify_households();

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'household_members', 'categories', 'stores', 'items', 'shopping_lists', 'shopping_list_entries',
    'shopping_priorities', 'storage_locations', 'pantry_stock', 'pantry_minimums'
  ] loop
    execute format(
      'create trigger realtime_insert after insert on homebase.%I referencing new table as changed_rows '
      'for each statement execute function homebase_private.notify_household_rows()', tbl);
    execute format(
      'create trigger realtime_update after update on homebase.%I referencing new table as changed_rows '
      'for each statement execute function homebase_private.notify_household_rows()', tbl);
  end loop;
end;
$$;

-- Rückweg zu 0028 (Push-Benachrichtigungen). NUR im Notfall und nach Rücksprache: Alle eingeschalteten Geräte und ihre Einstellungen gehen
-- verloren, jede Person müsste Meldungen neu einschalten. Haushalte, Listen, Termine und alles andere bleiben unverändert.
-- Ist 0030 angewendet, zuerst 0030_zuruecksetzen.sql ausführen: Das Aufräumen benutzt die Tabelle push_tickets mit.
-- Nur anhalten statt zurücksetzen: select cron.unschedule('homebase-push');
-- Danach die Serverfunktion homebase-push im Dashboard löschen, sie meldet sonst nur Fehler.
begin;
select cron.unschedule(jobid) from cron.job where jobname = 'homebase-push';   -- auch, wenn er schon angehalten ist
drop function homebase.push_register(text, text, text, boolean), homebase.push_unregister(), homebase.push_begin(text),
  homebase.push_finish(uuid, date, text[], boolean), homebase.push_test(uuid), homebase.push_keys(), homebase.push_keys_create(text), homebase.push_read(uuid, date);
drop function homebase_private.push_register(text, text, text, boolean), homebase_private.push_unregister(), homebase_private.push_begin(text),
  homebase_private.push_finish(uuid, date, text[], boolean), homebase_private.push_test(uuid), homebase_private.push_keys_create(text),
  homebase_private.push_keys(), homebase_private.push_tick(), homebase_private.push_due(), homebase_private.push_session_user(uuid);
drop table homebase_private.push_devices, homebase_private.push_sent, homebase_private.push_tickets, homebase.push_settings;
delete from vault.secrets where name = 'homebase_push_vapid';
-- Die Erweiterungen gab es vor 0028 nicht. Benutzt inzwischen eine andere App im Projekt den Zeitgeber, bleiben beide. Vorher nachsehen, ob eine
-- andere App pg_net ohne Zeitgeber benutzt: Dann diesen Block weglassen
do $$
begin
  if not exists (select 1 from cron.job) then
    drop extension pg_cron;
    drop extension pg_net;
  end if;
end;
$$;
commit;

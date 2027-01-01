-- Rückweg zu 0029 (Erinnerungen, Neues, Ruhezeit). NUR im Notfall und nach Rücksprache: Gewählte Erinnerungen und die Ruhezeit gehen
-- verloren. Termine, Aufgaben, Mitglieder und alles andere bleiben, ebenso der tägliche Überblick und die eingeschalteten Geräte.
-- VORHER die Serverfunktion homebase-push in der Fassung von Schritt 1 veröffentlichen (git show 00afee0:supabase/functions/homebase-push/…).
-- Die App-Fassung von Schritt 2 könnte danach keine Termine mit Erinnerung mehr hochladen: auch sie zurücknehmen.
begin;
drop trigger push_news_insert on homebase.tasks;
drop trigger push_news_update on homebase.tasks;
drop trigger push_news_insert on homebase.calendar_events;
drop trigger push_news_update on homebase.calendar_events;
drop trigger push_news_insert on homebase.calendar_event_changes;
drop trigger push_news_update on homebase.calendar_event_changes;
drop trigger push_news_insert on homebase.household_members;
drop trigger push_news_update on homebase.household_members;
-- push_tick wieder wie in 0028
create or replace function homebase_private.push_tick()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ticket text;
begin
  delete from homebase_private.push_tickets where expires_at <= now();
  delete from homebase_private.push_sent where day < current_date - 7;
  delete from cron.job_run_details r using cron.job j
   where j.jobid = r.jobid and j.jobname = 'homebase-push' and r.start_time < now() - interval '3 days';
  if not exists (select 1 from homebase_private.push_due()) then
    return;
  end if;
  ticket := encode(extensions.gen_random_bytes(32), 'hex');
  insert into homebase_private.push_tickets (hash, expires_at) values (sha256(convert_to(ticket, 'UTF8')), now() + interval '2 minutes');
  perform net.http_post(
    url := 'https://wjaefsxhantlwhcxauwh.supabase.co/functions/v1/homebase-push',
    body := jsonb_build_object('ticket', ticket),
    timeout_milliseconds := 60000);
end;
$$;
drop function homebase.push_start(text), homebase.push_claim(uuid, timestamptz, jsonb), homebase.push_release(uuid, timestamptz, boolean, boolean),
  homebase.push_read_now(uuid, timestamp, jsonb);
drop function homebase_private.push_start(text), homebase_private.push_claim(uuid, timestamptz, jsonb), homebase_private.push_release(uuid, timestamptz, boolean, boolean),
  homebase_private.push_news_due(), homebase_private.push_reminder_due(), homebase_private.push_remind_at(date, time, smallint),
  homebase_private.push_news_task(), homebase_private.push_news_event(), homebase_private.push_news_day(), homebase_private.push_news_member(),
  homebase_private.push_note(uuid, uuid, text, uuid, date, boolean, uuid, date, time);
drop table homebase_private.push_news, homebase_private.push_reminded;
alter table homebase.push_settings drop column news_on, drop column quiet_on, drop column quiet_from, drop column quiet_to;
alter table homebase.calendar_events drop column reminder_minutes;
commit;

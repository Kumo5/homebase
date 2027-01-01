-- =====================================================================================================
-- 0029: Push-Benachrichtigungen, Schritt 2: Termin-Erinnerungen, Neues aus dem Haushalt, Ruhezeit (Block H, docs/VISION.md 6.12)
--
-- Geändert wird an Bestehendem:
--   * calendar_events bekommt EINE leere Spalte (reminder_minutes). Keine Zeile und kein Zeitstempel ändert sich: Vorhandene Termine haben
--     keine Erinnerung, bis jemand eine wählt.
--   * push_settings bekommt vier Spalten mit Vorgaben (Neues an, Ruhezeit 22 bis 7 Uhr). Was jemand schon gewählt hat, bleibt.
--   * Vier Tabellen bekommen zusätzliche Trigger, die sich nach dem Speichern nur etwas merken (tasks, calendar_events,
--     calendar_event_changes, household_members). Geht dabei etwas schief, wird trotzdem gespeichert, nur die Meldung fällt aus.
--   * Die Funktion push_tick (0028) sieht zusätzlich nach Erinnerungen und Neuem. Rechte und Zeitplan bleiben.
-- Nicht berührt: alle Zeilen, alle Regeln (RLS), „Konto löschen“ und alles andere. Die bisherige Serverfunktion läuft damit unverändert weiter.
--
-- Was in einer Meldung steht, wird nie gespeichert, nur WORUM es geht (Nummern). Den Text liest die Datenbank erst beim Verschicken, als die
-- Person, die ihn bekommt: Ist die Aufgabe inzwischen gelöscht, erledigt, privat oder jemand anderem zugeteilt, ist der Termin vorbei oder
-- liegt er wieder wie vorher („Rückgängig“), kommt nichts.
--
-- Bekannte Grenzen: Absagen und Löschen melden nichts. Wird bei „reihum“ Termin und Person von Hand zugleich geändert, bleibt das still. Bei der
-- Umstellung auf Sommerzeit fällt eine Erinnerung weg, die zwischen 2:00 und 2:30 Uhr fällig wäre.
-- =====================================================================================================

-- 1) Spalten ---------------------------------------------------------------------------------------------------
-- Minuten vor dem Beginn; leer = keine. Ganztägig heißt 1440 „am Vortag um 18:00“, alles andere „am selben Tag um 8:00“
alter table homebase.calendar_events
  add column reminder_minutes smallint constraint calendar_events_erinnerung check (reminder_minutes in (0, 10, 60, 1440));

alter table homebase.push_settings
  add column news_on    boolean not null default true,
  add column quiet_on   boolean not null default true,
  add column quiet_from time    not null default '22:00',
  add column quiet_to   time    not null default '07:00';


-- 2) Merkzettel, gesperrt wie die aus 0028 ----------------------------------------------------------------------
-- Neues, das jemand erfahren soll. Bewusst ohne Fremdschlüssel: Sonst könnte ein Speichern auf „Konto löschen“ warten müssen. Was niemandem
-- mehr gehört, räumt push_tick weg
create table homebase_private.push_news (
  user_id      uuid not null,                     -- wer es erfahren soll
  household_id uuid not null,
  kind         text not null check (kind in ('task', 'event', 'member')),
  ref          uuid not null,                     -- Aufgabe, Termin oder Mitgliedschaft
  day          date,                              -- nur bei einem einzelnen Tag einer Serie
  moved        boolean not null,                  -- Termin verlegt statt neu
  actor        uuid,                              -- wer es war
  old_on       date,                              -- bei „verlegt“: was vorher galt, damit „Rückgängig“ nichts meldet
  old_at       time,
  created_at   timestamptz not null default now(),
  sent_at      timestamptz,
  unique nulls not distinct (user_id, kind, ref, day)
);

-- Welche Erinnerung schon verschickt ist. Mit dem Beginn: Wird der Termin danach verlegt, erinnert er noch einmal
create table homebase_private.push_reminded (
  user_id   uuid not null references auth.users (id) on delete cascade,
  event_id  uuid not null,
  starts_at timestamp not null,                   -- deutsche Uhrzeit; ganztägig: Mitternacht
  sent_at   timestamptz not null,
  primary key (user_id, event_id, starts_at)
);

revoke all on homebase_private.push_news, homebase_private.push_reminded from public, anon, authenticated, service_role;
alter table homebase_private.push_news     enable row level security;
alter table homebase_private.push_reminded enable row level security;


-- 3) Merken, was neu ist ------------------------------------------------------------------------------------------
-- Nur für Personen mit eingeschaltetem Gerät, die das wollen, und nie für eigene Aktionen
create function homebase_private.push_note(p_user uuid, p_household uuid, p_kind text, p_ref uuid, p_day date, p_moved boolean, p_actor uuid,
                                           p_old_on date, p_old_at time)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into homebase_private.push_news as n (user_id, household_id, kind, ref, day, moved, actor, old_on, old_at)
  select p_user, p_household, p_kind, p_ref, p_day, p_moved, p_actor, p_old_on, p_old_at
   where p_user is distinct from p_actor
     and exists (select 1 from homebase_private.push_devices d where d.user_id = p_user)
     and not exists (select 1 from homebase.push_settings s where s.user_id = p_user and (not s.news_on or p_household = any (s.muted_households)))
  on conflict (user_id, kind, ref, day) do update
    set moved = excluded.moved, actor = excluded.actor, old_on = excluded.old_on, old_at = excluded.old_at, created_at = now(), sent_at = null
    where n.sent_at is not null;      -- wartet es noch, bleibt es, wie es ist
$$;

-- Aufgabe zugeteilt
create function homebase_private.push_news_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.assigned_to is not distinct from old.assigned_to
       -- „Reihum“ rückt beim Abhaken von selbst weiter. Das sagt der tägliche Überblick, wenn es so weit ist
       or (new.rotation is not null and old.rotation is not null and new.due_on is distinct from old.due_on) then
      return null;
    end if;
  end if;
  perform homebase_private.push_note(m.user_id, new.household_id, 'task', new.id, null, false, (select auth.uid()), null, null)
     from homebase.household_members m
    where m.id = new.assigned_to and m.user_id is not null and m.deleted_at is null;
  return null;
exception when others then
  raise warning 'push_news_task %', sqlstate;      -- nie das Speichern aufhalten
  return null;
end;
$$;

-- Termin mit mir: neu, oder anderer Tag oder andere Uhrzeit
create function homebase_private.push_news_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  before uuid[] := '{}';
  starts date;
  at     time;
  moved  boolean := false;
begin
  if new.recurrence is null and new.ends_on < current_date then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    before := old.participants;
    starts := old.starts_on;
    at := old.start_time;
    moved := (new.starts_on, new.start_time) is distinct from (starts, at);
  end if;
  perform homebase_private.push_note(m.user_id, new.household_id, 'event', new.id, null, m.id = any (before), (select auth.uid()), starts, at)
     from homebase.household_members m
    where m.household_id = new.household_id and m.id = any (new.participants) and m.user_id is not null and m.deleted_at is null
      and (moved or not m.id = any (before));
  return null;
exception when others then
  raise warning 'push_news_event %', sqlstate;
  return null;
end;
$$;

-- Dasselbe für einen einzelnen Tag einer Serie, verglichen mit dem, was vorher für diesen Tag galt. Fällt die Änderung weg, gilt wieder die Serie
create function homebase_private.push_news_day()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  before  uuid[];
  starts  date := new.original_on;
  at      time;
  changed timestamptz;
  people  uuid[] := new.participants;
  now_on  date := new.starts_on;
  now_at  time := new.start_time;
  moved   boolean;
begin
  select e.participants, e.start_time, e.updated_at into before, at, changed
    from homebase.calendar_events e where e.id = new.event_id and e.deleted_at is null;
  if not found then
    return null;
  end if;
  if new.deleted_at is not null then
    -- Zusammen mit der Serie geändert: Neuer Rhythmus, den Tag gibt es vielleicht gar nicht mehr
    if old.cancelled or changed = new.updated_at then
      return null;
    end if;
    people := before;
    now_on := starts;
    now_at := at;
  end if;
  if now_on < current_date and (new.deleted_at is not null or new.ends_on < current_date) then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    if old.deleted_at is not null and changed = new.updated_at then
      return null;      -- „Rückgängig“ für die ganze Serie bringt auch ihre geänderten Tage zurück
    elsif old.deleted_at is null and not old.cancelled then
      before := old.participants;
      starts := old.starts_on;
      at := old.start_time;
    end if;
  end if;
  moved := (now_on, now_at) is distinct from (starts, at);
  perform homebase_private.push_note(m.user_id, new.household_id, 'event', new.event_id, new.original_on, m.id = any (before), (select auth.uid()), starts, at)
     from homebase.household_members m
    where m.household_id = new.household_id and m.id = any (people) and m.user_id is not null and m.deleted_at is null
      and (moved or not m.id = any (before));
  return null;
exception when others then
  raise warning 'push_news_day %', sqlstate;
  return null;
end;
$$;

-- Jemand ist beigetreten: alle anderen im Haushalt
create function homebase_private.push_news_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform homebase_private.push_note(m.user_id, new.household_id, 'member', new.id, null, false, new.user_id, null, null)
     from homebase.household_members m
    where m.household_id = new.household_id and m.id <> new.id and m.user_id is not null and m.deleted_at is null;
  return null;
exception when others then
  raise warning 'push_news_member %', sqlstate;
  return null;
end;
$$;

create trigger push_news_insert after insert on homebase.tasks for each row
  when (new.assigned_to is not null and new.deleted_at is null) execute function homebase_private.push_news_task();
create trigger push_news_update after update on homebase.tasks for each row
  when (new.assigned_to is not null and new.deleted_at is null) execute function homebase_private.push_news_task();
create trigger push_news_insert after insert on homebase.calendar_events for each row
  when (cardinality(new.participants) > 0 and new.deleted_at is null) execute function homebase_private.push_news_event();
create trigger push_news_update after update on homebase.calendar_events for each row
  when (cardinality(new.participants) > 0 and new.deleted_at is null) execute function homebase_private.push_news_event();
create trigger push_news_insert after insert on homebase.calendar_event_changes for each row
  when (cardinality(new.participants) > 0 and new.deleted_at is null and not new.cancelled) execute function homebase_private.push_news_day();
create trigger push_news_update after update on homebase.calendar_event_changes for each row
  when (not new.cancelled and (new.deleted_at is null or old.deleted_at is null)) execute function homebase_private.push_news_day();
create trigger push_news_insert after insert on homebase.household_members for each row
  when (new.user_id is not null and new.deleted_at is null) execute function homebase_private.push_news_member();
create trigger push_news_update after update on homebase.household_members for each row
  when (new.user_id is not null and old.deleted_at is not null and new.deleted_at is null) execute function homebase_private.push_news_member();


-- 4) Zeitgeber ------------------------------------------------------------------------------------------------------
-- Wer hat Neues, das mindestens 3 Minuten alt ist? Mit dem 5-Minuten-Takt kommt es gesammelt nach 3 bis 8 Minuten. In der Ruhezeit niemand:
-- Dann wartet es bis zu ihrem Ende. Älter als ein Tag ist es nicht mehr neu
create function homebase_private.push_news_due()
returns table (user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct n.user_id
    from homebase_private.push_news n
    cross join (select (now() at time zone 'Europe/Berlin')::time as t) c
    left join homebase.push_settings s on s.user_id = n.user_id
   where n.sent_at is null and n.created_at between now() - interval '1 day' and now() - interval '3 minutes'
     and coalesce(s.news_on, true)
     and not (coalesce(s.quiet_on, true)
              and case when coalesce(s.quiet_from, '22:00') <= coalesce(s.quiet_to, '07:00')
                       then c.t >= s.quiet_from and c.t < s.quiet_to
                       else c.t >= coalesce(s.quiet_from, '22:00') or c.t < coalesce(s.quiet_to, '07:00') end)
     and exists (select 1 from homebase_private.push_devices d where d.user_id = n.user_id and homebase_private.push_session_user(d.session_id) is not null);
$$;

-- Wann erinnert wird, in deutscher Uhrzeit. Dieselbe Regel wie remindAt in der App (calendar/data/reminder.ts)
create function homebase_private.push_remind_at(p_day date, p_time time, p_minutes smallint)
returns timestamp language sql immutable set search_path = ''
as $$
  select case when p_time is not null then p_day + p_time - make_interval(mins => p_minutes)
              when p_minutes = 1440 then p_day - interval '6 hours'
              else p_day + interval '8 hours' end;
$$;

-- Für wen könnte jetzt eine Erinnerung fällig sein (in den letzten 30 Minuten, falls ein Lauf ausfiel)? Nur eine Vorauswahl: Bei Serien zählt
-- hier allein die Uhrzeit. Ob der Termin an dem Tag stattfindet und wen er betrifft, rechnet die Serverfunktion mit den Regeln der App
create function homebase_private.push_reminder_due()
returns table (user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct d.user_id
    from (select now() at time zone 'Europe/Berlin' as t) n
    cross join generate_series(-1, 1) k
    cross join lateral (select n.t::date + k as day) x
    join lateral (
      select e.id, e.household_id, e.visibility, e.created_by, e.start_time, e.reminder_minutes
        from homebase.calendar_events e
       where e.reminder_minutes is not null and e.deleted_at is null
         and (e.starts_on = x.day or (e.recurrence is not null and e.starts_on < x.day
              and coalesce(substring(e.recurrence from 'UNTIL=([0-9]{8})'), '99991231') >= to_char(x.day, 'YYYYMMDD')))
      union all
      select e.id, e.household_id, e.visibility, e.created_by, c.start_time, e.reminder_minutes
        from homebase.calendar_event_changes c join homebase.calendar_events e on e.id = c.event_id
       where e.reminder_minutes is not null and e.deleted_at is null and c.deleted_at is null and not c.cancelled and c.starts_on = x.day
    ) e on n.t - interval '30 minutes' < homebase_private.push_remind_at(x.day, e.start_time, e.reminder_minutes)
       and n.t >= homebase_private.push_remind_at(x.day, e.start_time, e.reminder_minutes)
    join homebase.household_members m on m.household_id = e.household_id and m.deleted_at is null
     and (e.visibility = 'household' or m.user_id = e.created_by)
    join homebase_private.push_devices d on d.user_id = m.user_id
    left join homebase.push_settings s on s.user_id = d.user_id
   where not 'calendar' = any (coalesce(s.muted_kinds, '{}')) and not e.household_id = any (coalesce(s.muted_households, '{}'))
     and not exists (select 1 from homebase_private.push_reminded r
                      where r.user_id = d.user_id and r.event_id = e.id and r.starts_at = x.day + coalesce(e.start_time, '00:00'))
     and homebase_private.push_session_user(d.session_id) is not null;
$$;

-- Wie in 0028. Neu sind das Aufräumen der beiden Merkzettel und die zwei weiteren Gründe, die Serverfunktion anzustoßen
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
  delete from homebase_private.push_reminded where sent_at < now() - interval '3 days';
  delete from homebase_private.push_news n where n.created_at < now() - interval '1 day' or n.sent_at < now() - interval '1 hour'
     or not exists (select 1 from homebase_private.push_devices d where d.user_id = n.user_id);
  delete from cron.job_run_details r using cron.job j
   where j.jobid = r.jobid and j.jobname = 'homebase-push' and r.start_time < now() - interval '3 days';
  if not exists (select 1 from homebase_private.push_due()) and not exists (select 1 from homebase_private.push_news_due())
     and not exists (select 1 from homebase_private.push_reminder_due()) then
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


-- 5) Für die Serverfunktion (nur service_role) ------------------------------------------------------------------------
-- Karte einlösen (push_begin aus 0028 prüft sie und liefert den Überblick), dazu: wer jetzt eine Erinnerung oder Neues bekommen könnte.
-- Neues gilt ab hier als verschickt, damit es nie doppelt kommt; „taken“ kennzeichnet genau diesen Durchgang
create function homebase_private.push_start(p_ticket text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  days   jsonb := homebase_private.push_begin(p_ticket);
  people jsonb;
begin
  with due as materialized (
    select q.user_id, bool_or(q.news) as news, bool_or(q.remind) as remind
      from (select user_id, true as news, false as remind from homebase_private.push_news_due()
            union all select user_id, false, true from homebase_private.push_reminder_due()) q
     group by q.user_id order by q.user_id limit 50
  ), taken as (
    update homebase_private.push_news n set sent_at = now()
      from due where due.news and n.user_id = due.user_id and n.sent_at is null and n.created_at > now() - interval '1 day'
    returning n.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'user', due.user_id, 'remind', due.remind,
           'news', (select coalesce(jsonb_agg(jsonb_build_object('household_id', n.household_id, 'kind', n.kind, 'ref', n.ref, 'day', n.day, 'moved', n.moved,
                                                                 'actor', n.actor, 'old_on', n.old_on, 'old_at', n.old_at) order by n.created_at, n.ref), '[]') from taken n where n.user_id = due.user_id),
           'devices', (select jsonb_agg(jsonb_build_object('session', d.session_id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth_key,
                                                           'detailed', d.detailed))
                         from homebase_private.push_devices d
                        where d.user_id = due.user_id and homebase_private.push_session_user(d.session_id) is not null))), '[]')
    into people from due;
  return jsonb_build_object('days', days, 'people', people, 'taken', now(),
                            'now', to_char(now() at time zone 'Europe/Berlin', 'YYYY-MM-DD"T"HH24:MI'));
end;
$$;

-- Erinnerungen übernehmen: liefert nur die, die noch nicht verschickt sind
create function homebase_private.push_claim(p_user uuid, p_taken timestamptz, p_items jsonb)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  with fresh as (
    insert into homebase_private.push_reminded (user_id, event_id, starts_at, sent_at)
      select p_user, i.event_id, i.starts_at, p_taken from jsonb_to_recordset(p_items) as i (event_id uuid, starts_at timestamp)
      on conflict do nothing
      returning event_id, starts_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('event_id', f.event_id, 'starts_at', to_char(f.starts_at, 'YYYY-MM-DD"T"HH24:MI'))), '[]') from fresh f;
$$;

-- Kam nirgends etwas an: Der nächste Lauf versucht es noch einmal
create function homebase_private.push_release(p_user uuid, p_taken timestamptz, p_news boolean, p_reminders boolean)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update homebase_private.push_news set sent_at = null where p_news and user_id = p_user and sent_at = p_taken;
  delete from homebase_private.push_reminded where p_reminders and user_id = p_user and sent_at = p_taken;
$$;

-- Termine mit Erinnerung rund um jetzt und der Inhalt zu „Neues“. Gelesen wird wie in push_read (0028) ALS diese Person, mit genau den Regeln
-- (RLS) ihrer App. Bewusst ohne „security definer“, sonst griffen die Regeln nicht. Notizen werden gar nicht erst gelesen.
create function homebase.push_read_now(p_session uuid, p_now timestamp, p_news jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  uid        uuid := homebase_private.push_session_user(p_session);
  old_role   text := current_setting('role');
  old_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  result     jsonb;
begin
  if uid is null then
    return null;
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2', 'session_id', p_session)::text, true);
  perform set_config('role', 'authenticated', true);

  select coalesce(jsonb_agg(jsonb_build_object(
    'household_id', h.id,
    'name', h.name,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'role', m.role, 'isMe', m.user_id is not distinct from uid)), '[]')
      from homebase.household_members m where m.household_id = h.id and m.deleted_at is null),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'household_id', e.household_id, 'title', e.title, 'starts_on', e.starts_on,
        'start_time', e.start_time, 'ends_on', e.ends_on, 'end_time', e.end_time, 'location', e.location, 'recurrence', e.recurrence,
        'participants', e.participants, 'visibility', e.visibility, 'created_by', e.created_by, 'reminder_minutes', e.reminder_minutes,
        'moved_to_private', e.moved_to_private, 'deleted_at', e.deleted_at)), '[]')
      from homebase.calendar_events e where e.household_id = h.id and e.deleted_at is null and e.reminder_minutes is not null
       and (e.recurrence is not null or e.starts_on between p_now::date - 1 and p_now::date + 1)),
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('event_id', c.event_id, 'original_on', c.original_on, 'cancelled', c.cancelled, 'title', c.title,
        'starts_on', c.starts_on, 'start_time', c.start_time, 'ends_on', c.ends_on, 'end_time', c.end_time, 'location', c.location,
        'participants', c.participants, 'deleted_at', c.deleted_at)), '[]')
      from homebase.calendar_event_changes c join homebase.calendar_events e on e.id = c.event_id and e.reminder_minutes is not null and e.deleted_at is null
     where c.household_id = h.id and c.deleted_at is null),
    'news', (select coalesce(jsonb_agg(jsonb_build_object('kind', n.kind, 'id', n.ref, 'day', n.day, 'moved', n.moved, 'title', i.title, 'starts_on', i.starts_on,
        'start_time', i.start_time, 'series', i.series, 'cleaning', i.cleaning,
        'by', (select b.display_name from homebase.household_members b where b.household_id = h.id and b.user_id = n.actor and b.deleted_at is null))
        order by n.pos), '[]')
      from rows from (jsonb_to_recordset(p_news) as (household_id uuid, kind text, ref uuid, day date, moved boolean, actor uuid, old_on date, old_at time))
           with ordinality as n (household_id, kind, ref, day, moved, actor, old_on, old_at, pos)
      cross join lateral (
        select t.title, null::date as starts_on, null::time as start_time, false as series,
               coalesce((select k.cleaning_area from homebase.task_categories k where k.id = t.category_id and k.deleted_at is null), false) as cleaning
          from homebase.tasks t
         where n.kind = 'task' and t.id = n.ref and t.household_id = h.id and t.deleted_at is null
           and t.assigned_to = (select me.id from homebase.household_members me where me.household_id = h.id and me.user_id = uid and me.deleted_at is null)
           and not (t.recurrence is null and exists (select 1 from homebase.task_completions d where d.task_id = t.id and d.due_on is null and d.deleted_at is null))
        union all
        select e.title, e.starts_on, e.start_time, e.recurrence is not null, false
          from homebase.calendar_events e
         where n.kind = 'event' and n.day is null and e.id = n.ref and e.household_id = h.id and e.deleted_at is null
           and (select me.id from homebase.household_members me where me.household_id = h.id and me.user_id = uid and me.deleted_at is null) = any (e.participants)
           and (e.recurrence is not null or e.ends_on + coalesce(e.end_time, e.start_time, '24:00') > p_now)
           and not (n.moved and (e.starts_on, e.start_time) is not distinct from (n.old_on, n.old_at))
        union all
        select c.title, c.starts_on, c.start_time, false, false
          from homebase.calendar_event_changes c join homebase.calendar_events e on e.id = c.event_id and e.deleted_at is null
         where n.kind = 'event' and c.original_on = n.day and c.event_id = n.ref and c.household_id = h.id and c.deleted_at is null and not c.cancelled
           and (select me.id from homebase.household_members me where me.household_id = h.id and me.user_id = uid and me.deleted_at is null) = any (c.participants)
           and c.ends_on + coalesce(c.end_time, c.start_time, '24:00') > p_now
           and not (n.moved and (c.starts_on, c.start_time) is not distinct from (n.old_on, n.old_at))
        union all
        -- Der Tag ist wieder wie die Serie
        select e.title, n.day, e.start_time, false, false
          from homebase.calendar_events e
         where n.kind = 'event' and n.day is not null and e.id = n.ref and e.household_id = h.id and e.deleted_at is null
           and not exists (select 1 from homebase.calendar_event_changes c where c.event_id = e.id and c.original_on = n.day and c.deleted_at is null)
           and (select me.id from homebase.household_members me where me.household_id = h.id and me.user_id = uid and me.deleted_at is null) = any (e.participants)
           and n.day + coalesce(e.start_time, '24:00') > p_now
           and not (n.moved and (n.day, e.start_time) is not distinct from (n.old_on, n.old_at))
        union all
        select m.display_name, null, null, false, false
          from homebase.household_members m
         where n.kind = 'member' and m.id = n.ref and m.household_id = h.id and m.deleted_at is null
      ) i
     where n.household_id = h.id)
  ) order by h.created_at, h.id), '[]')
  into result
  from homebase.households h
  where h.deleted_at is null
    and exists (select 1 from homebase.household_members me where me.household_id = h.id and me.user_id = uid and me.deleted_at is null)
    and not exists (select 1 from homebase.push_settings s where s.user_id = uid and h.id = any (s.muted_households));

  perform set_config('role', old_role, true);
  perform set_config('request.jwt.claims', old_claims, true);
  return result;
end;
$$;

create function homebase.push_start(p_ticket text) returns jsonb language sql volatile set search_path = ''
as $$ select homebase_private.push_start(p_ticket); $$;
create function homebase.push_claim(p_user uuid, p_taken timestamptz, p_items jsonb) returns jsonb language sql volatile set search_path = ''
as $$ select homebase_private.push_claim(p_user, p_taken, p_items); $$;
create function homebase.push_release(p_user uuid, p_taken timestamptz, p_news boolean, p_reminders boolean) returns void language sql volatile set search_path = ''
as $$ select homebase_private.push_release(p_user, p_taken, p_news, p_reminders); $$;


-- 6) Rechte: erst alles sperren, dann nur für die Serverfunktion öffnen ---------------------------------------------------
revoke execute on function
  homebase_private.push_note(uuid, uuid, text, uuid, date, boolean, uuid, date, time),
  homebase_private.push_news_task(), homebase_private.push_news_event(), homebase_private.push_news_day(), homebase_private.push_news_member(),
  homebase_private.push_news_due(), homebase_private.push_reminder_due(), homebase_private.push_remind_at(date, time, smallint),
  homebase_private.push_start(text), homebase.push_start(text),
  homebase_private.push_claim(uuid, timestamptz, jsonb), homebase.push_claim(uuid, timestamptz, jsonb),
  homebase_private.push_release(uuid, timestamptz, boolean, boolean), homebase.push_release(uuid, timestamptz, boolean, boolean),
  homebase.push_read_now(uuid, timestamp, jsonb)
from public, anon, authenticated, service_role;
grant execute on function
  homebase_private.push_start(text), homebase.push_start(text),
  homebase_private.push_claim(uuid, timestamptz, jsonb), homebase.push_claim(uuid, timestamptz, jsonb),
  homebase_private.push_release(uuid, timestamptz, boolean, boolean), homebase.push_release(uuid, timestamptz, boolean, boolean),
  homebase.push_read_now(uuid, timestamp, jsonb)
to service_role;

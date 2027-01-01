-- =====================================================================================================
-- 0028: Push-Benachrichtigungen, Schritt 1: Grundlage und täglicher Überblick (Block H, docs/VISION.md 6.12)
--
-- Zwei Sicherheitsfragen, hier beantwortet:
--   1) Wo liegt der geheime Push-Schlüssel? Nur verschlüsselt im Supabase-Tresor (Vault), Eintrag „homebase_push_vapid“. Die Serverfunktion
--      erzeugt ihn beim ersten Mal selbst. Er steht in keiner Tabelle der App, in keiner Datei und in keinem Protokoll. Die
--      Serverfunktion holt ihn über push_keys(), und die darf nur der Server aufrufen (Abschnitt 5).
--   2) Wie weist sich der Zeitgeber aus? Mit einer Einmal-Karte statt mit einem festen Geheimnis (Abschnitt 4): Die Datenbank würfelt je
--      Aufruf 64 Zeichen, merkt sich nur deren Prüfsumme und schickt die Karte mit. Die Serverfunktion legt sie der Datenbank wieder vor;
--      dabei wird sie gelöscht. Gültig 2 Minuten, genau einmal. Im Zeitplan, in dieser Datei und in den Protokollen steht kein Geheimnis.
--      (Supabase warnt, dass pg_net mitgeschickte Schlüssel kurz im Klartext ablegt. Hier läge dort höchstens eine Karte, die nur einmal
--      „prüfe, wer jetzt seinen Überblick bekommt“ auslöst. Das Leserecht auf diese Ablage vergibt Supabase selbst, es lässt sich hier nicht entziehen;
--      über die Schnittstelle der App ist sie nicht erreichbar.)
--
-- Geändert wird an Bestehendem NICHTS: keine vorhandene Tabelle, Zeile, Regel (RLS), Funktion und kein Trigger. „Konto löschen“ passt
-- unverändert, weil alles Neue am Konto hängt und mit ihm verschwindet.
-- Neu: zwei Erweiterungen (pg_cron, pg_net), eine Tabelle für die App, drei gesperrte Tabellen, Funktionen, ein Eintrag im Zeitplan.
-- =====================================================================================================

-- 1) Erweiterungen: Zeitgeber und Aufruf einer Webadresse aus der Datenbank. Beide gehören zu Supabase ----------
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;


-- 2) Tabellen -------------------------------------------------------------------------------------------------
-- Was jemand bekommen möchte, gilt auf allen eigenen Geräten. Keine Zeile = Vorgaben. Keine Sync-Tabelle: Ohne Internet kommen ohnehin
-- keine Meldungen. Jede Person sieht und ändert nur die eigene Zeile.
create table homebase.push_settings (
  user_id          uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  daily_on         boolean not null default true,
  daily_time       time not null default '07:00' check (daily_time <= '22:00'),       -- deutsche Uhrzeit; danach reichten die 2 Stunden zum Nachholen nicht
  muted_kinds      text[] not null default '{finance}'
                     check (muted_kinds <@ array['calendar', 'tasks', 'cleaning', 'recipes', 'pantry', 'finance'] and cardinality(muted_kinds) <= 6),
  muted_households uuid[] not null default '{}' check (cardinality(muted_households) <= 200)
);

revoke all on homebase.push_settings from public, anon, authenticated;
grant select, insert, update on homebase.push_settings to authenticated;
grant all on homebase.push_settings to service_role;
alter table homebase.push_settings enable row level security;

create policy "push_settings: lesen" on homebase.push_settings for select to authenticated
  using ( user_id = (select auth.uid()) );
create policy "push_settings: anlegen" on homebase.push_settings for insert to authenticated
  with check ( user_id = (select auth.uid()) );
create policy "push_settings: ändern" on homebase.push_settings for update to authenticated
  using ( user_id = (select auth.uid()) ) with check ( user_id = (select auth.uid()) );
create policy "push_settings: zweiter Faktor (zusätzlich)" on homebase.push_settings as restrictive for all to authenticated
  using ((select homebase_private.require_second_factor())) with check ((select homebase_private.require_second_factor()));

-- Die Zustelladresse eines Geräts hängt an seiner Anmeldung: Abmelden, „Andere Geräte abmelden“ und Konto löschen entfernen sie von selbst.
create table homebase_private.push_devices (
  session_id uuid primary key references auth.sessions (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  -- Nur die Zustelldienste von Google, Mozilla, Apple und Microsoft. Sonst könnte jemand den Server beliebige Adressen aufrufen lassen
  endpoint   text not null unique check (char_length(endpoint) <= 1000 and endpoint ~
    '^https://(fcm\.googleapis\.com|jmt17\.google\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)/[!-~]+$'),
  p256dh     text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),    -- öffentlicher Schlüssel des Geräts
  auth_key   text not null check (auth_key ~ '^[A-Za-z0-9_-]{22}$'),
  detailed   boolean not null default false,                           -- „Ausführlich“ statt „Kurz“
  tested_at  timestamptz
);
create index push_devices_user_idx on homebase_private.push_devices (user_id);

-- Merkzettel gegen doppelte Meldungen: welcher Überblick schon verschickt ist
create table homebase_private.push_sent (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  primary key (user_id, day)
);

-- Einmal-Karten des Zeitgebers, nur als Prüfsumme
create table homebase_private.push_tickets (
  hash       bytea primary key,
  expires_at timestamptz not null
);

-- Gesperrt: Weder App noch Server-Rolle kommen direkt heran, nur die Funktionen unten
revoke all on homebase_private.push_devices, homebase_private.push_sent, homebase_private.push_tickets from public, anon, authenticated, service_role;
alter table homebase_private.push_devices enable row level security;
alter table homebase_private.push_sent    enable row level security;
alter table homebase_private.push_tickets enable row level security;


-- 3) Für die App: dieses Gerät ein- und ausschalten ------------------------------------------------------------
create function homebase_private.push_register(p_endpoint text, p_p256dh text, p_auth text, p_detailed boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  sid uuid := ((select auth.jwt()) ->> 'session_id')::uuid;
begin
  -- Person und Anmeldung kommen nur aus dem geprüften Token
  if uid is null or not exists (select 1 from auth.sessions s where s.id = sid and s.user_id = uid) then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  -- Dasselbe Gerät nach neuer Anmeldung, auch mit anderem Konto: Die alte Zuordnung endet
  delete from homebase_private.push_devices where endpoint = p_endpoint and session_id <> sid;
  insert into homebase_private.push_devices as d (session_id, user_id, endpoint, p256dh, auth_key, detailed)
    values (sid, uid, p_endpoint, p_p256dh, p_auth, coalesce(p_detailed, false))
    on conflict (session_id) do update
      set endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth_key = excluded.auth_key, detailed = excluded.detailed;
end;
$$;

create function homebase_private.push_unregister()
returns void language sql volatile security definer set search_path = ''
as $$
  delete from homebase_private.push_devices
   where session_id = ((select auth.jwt()) ->> 'session_id')::uuid and user_id = (select auth.uid());
$$;

create function homebase.push_register(p_endpoint text, p_p256dh text, p_auth text, p_detailed boolean)
returns void language sql volatile set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.push_register(p_endpoint, p_p256dh, p_auth, p_detailed); $$;

-- Auch hier gilt der zweite Faktor wie überall. Beim Abmelden darf der Aufruf scheitern: Mit der Anmeldung verschwindet das Gerät von selbst
create function homebase.push_unregister()
returns void language sql volatile set search_path = ''
as $$ select homebase_private.require_second_factor(); select homebase_private.push_unregister(); $$;


-- 4) Zeitgeber -------------------------------------------------------------------------------------------------
-- Gilt diese Anmeldung noch, und dürfte sie Daten sehen? Dieselbe Regel wie second_factor_ok (0022). Liefert die Person, sonst nichts
create function homebase_private.push_session_user(p_session uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.user_id from auth.sessions s join auth.users u on u.id = s.user_id
   where s.id = p_session
     and (s.not_after is null or s.not_after > now())
     and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
     and (s.aal = 'aal2' or not exists (
       select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified' and f.factor_type <> 'recovery_code'));
$$;

-- Wer bekommt jetzt den Überblick? Ab der eingestellten Uhrzeit, höchstens 2 Stunden später (Ausfall), je Tag einmal
create function homebase_private.push_due()
returns table (user_id uuid, day date)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct d.user_id, n.t::date
    from homebase_private.push_devices d
    cross join (select now() at time zone 'Europe/Berlin' as t) n
    left join homebase.push_settings s on s.user_id = d.user_id
   where coalesce(s.daily_on, true)
     and n.t >= n.t::date + coalesce(s.daily_time, '07:00')
     and n.t <  n.t::date + coalesce(s.daily_time, '07:00') + interval '2 hours'
     and not exists (select 1 from homebase_private.push_sent x where x.user_id = d.user_id and x.day = n.t::date)
     and homebase_private.push_session_user(d.session_id) is not null;
$$;

-- Läuft alle 5 Minuten. Ist niemand dran, geschieht nichts. Sonst: Karte würfeln, Prüfsumme merken, Serverfunktion anstoßen
create function homebase_private.push_tick()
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


-- 5) Für die Serverfunktion (nur service_role) -----------------------------------------------------------------
-- Karte einlösen und die Personen übernehmen, die jetzt dran sind. Ungültig, abgelaufen oder schon benutzt: Abbruch.
-- Gemerkt wird VOR dem Verschicken: Stürzt die Funktion danach ab, fällt der Überblick an dem Tag aus, statt doppelt zu kommen
create function homebase_private.push_begin(p_ticket text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  delete from homebase_private.push_tickets where hash = sha256(convert_to(p_ticket, 'UTF8')) and expires_at > now();
  if not found then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  with mine as (
    insert into homebase_private.push_sent (user_id, day)
      select q.user_id, q.day from homebase_private.push_due() q limit 50
      on conflict do nothing
      returning user_id, day
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'user', m.user_id, 'day', m.day,
           'muted', coalesce(s.muted_kinds, '{finance}'),
           'devices', (select jsonb_agg(jsonb_build_object('session', d.session_id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth_key,
                                                           'detailed', d.detailed))
                         from homebase_private.push_devices d
                        where d.user_id = m.user_id and homebase_private.push_session_user(d.session_id) is not null))), '[]')
    into result
    from mine m left join homebase.push_settings s on s.user_id = m.user_id;
  return result;
end;
$$;

-- Nach dem Verschicken: abgemeldete Geräte entfernen. Kam nirgends etwas an (Zustelldienst gestört), versucht es der nächste Lauf noch einmal
create function homebase_private.push_finish(p_user uuid, p_day date, p_gone text[], p_retry boolean)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from homebase_private.push_devices where user_id = p_user and endpoint = any (p_gone);
  if p_retry then
    delete from homebase_private.push_sent where user_id = p_user and day = p_day;
  end if;
end;
$$;

-- Testmeldung: nur an das Gerät der angegebenen Anmeldung, höchstens alle 20 Sekunden. null = nicht eingeschaltet oder zu schnell
create function homebase_private.push_test(p_session uuid)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  update homebase_private.push_devices d set tested_at = now()
   where d.session_id = p_session and homebase_private.push_session_user(p_session) = d.user_id
     and (d.tested_at is null or d.tested_at < now() - interval '20 seconds')
  returning jsonb_build_object('user', d.user_id, 'session', d.session_id, 'endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth_key, 'detailed', d.detailed);
$$;

-- Das Schlüsselpaar aus dem Tresor; null = noch keins da
create function homebase_private.push_keys()
returns text language sql stable security definer set search_path = ''
as $$ select decrypted_secret from vault.decrypted_secrets where name = 'homebase_push_vapid'; $$;

-- Einmal anlegen, nie überschreiben: Mit einem neuen Schlüssel wären alle angemeldeten Geräte ungültig. Liefert, was gilt
create function homebase_private.push_keys_create(p_keys text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_keys is null or octet_length(p_keys) not between 100 and 1000 then
    raise exception 'invalid_keys' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('homebase:push_keys', 0));
  if homebase_private.push_keys() is null then
    perform vault.create_secret(p_keys, 'homebase_push_vapid', 'HOMEBASE: Schlüsselpaar für Push-Benachrichtigungen');
  end if;
  return homebase_private.push_keys();
end;
$$;

-- Was steht für diese Person heute an? Gelesen wird ALS diese Person, mit genau den Regeln (RLS), die auch für ihre App gelten:
-- Mitgliedschaft, „Nur für mich“, Gäste ohne Finanzen, zweiter Faktor. Bewusst ohne „security definer“, sonst griffen die Regeln nicht.
-- Notizen, Orte und Beträge werden gar nicht erst gelesen. Zeitpunkte kommen als deutsche Uhrzeit.
create function homebase.push_read(p_session uuid, p_day date)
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
  -- push_session_user hat den zweiten Faktor schon geprüft, deshalb gilt die Anmeldung hier als vollständig
  perform set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2', 'session_id', p_session)::text, true);
  perform set_config('role', 'authenticated', true);

  select coalesce(jsonb_agg(jsonb_build_object(
    'household_id', h.id,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'role', m.role, 'isMe', m.user_id is not distinct from uid)), '[]')
      from homebase.household_members m where m.household_id = h.id and m.deleted_at is null),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'starts_on', e.starts_on, 'start_time', e.start_time, 'ends_on', e.ends_on,
        'end_time', e.end_time, 'recurrence', e.recurrence, 'participants', e.participants, 'visibility', e.visibility, 'created_by', e.created_by,
        'moved_to_private', e.moved_to_private, 'deleted_at', e.deleted_at)), '[]')
      from homebase.calendar_events e where e.household_id = h.id and e.deleted_at is null
       and (e.recurrence is not null or p_day between e.starts_on and e.ends_on)),
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('event_id', c.event_id, 'original_on', c.original_on, 'cancelled', c.cancelled, 'title', c.title,
        'starts_on', c.starts_on, 'start_time', c.start_time, 'ends_on', c.ends_on, 'end_time', c.end_time, 'participants', c.participants, 'deleted_at', c.deleted_at)), '[]')
      from homebase.calendar_event_changes c where c.household_id = h.id and c.deleted_at is null),
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'due_on', t.due_on, 'due_time', t.due_time, 'recurrence', t.recurrence,
        'repeat_mode', t.repeat_mode, 'rotation', t.rotation, 'assigned_to', t.assigned_to, 'category_id', t.category_id, 'visibility', t.visibility,
        'created_by', t.created_by, 'created_at', t.created_at, 'moved_to_private', t.moved_to_private, 'deleted_at', t.deleted_at)), '[]')
      from homebase.tasks t where t.household_id = h.id and t.deleted_at is null and t.due_on <= p_day),
    'completions', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'task_id', c.task_id, 'due_on', c.due_on, 'assigned_to', c.assigned_to, 'deleted_at', c.deleted_at,
        'completed_at', to_char(c.completed_at at time zone 'Europe/Berlin', 'YYYY-MM-DD"T"HH24:MI:SS'))), '[]')
      from homebase.task_completions c join homebase.tasks t on t.id = c.task_id and t.deleted_at is null and t.due_on <= p_day
     where c.household_id = h.id and c.deleted_at is null and (c.due_on is null or c.due_on >= t.due_on)),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'cleaning_area', k.cleaning_area)), '[]')
      from homebase.task_categories k where k.household_id = h.id and k.deleted_at is null),
    'duty', (select jsonb_build_object('active', w.active, 'members', w.members, 'starts_on', w.starts_on, 'deleted_at', w.deleted_at)
      from homebase.cleaning_duty w where w.household_id = h.id and w.deleted_at is null),
    'dishes', (select coalesce(jsonb_agg(coalesce(r.title, p.title) order by array_position(array['breakfast', 'lunch', 'dinner', 'snack'], p.slot), p.created_at), '[]')
      from homebase.meal_plan_entries p left join homebase.recipes r on r.id = p.recipe_id
     where p.household_id = h.id and p.deleted_at is null and p.planned_on = p_day and p.cooked_at is null and (p.recipe_id is null or r.deleted_at is null)),
    'stock', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'expires_on', s.expires_on) order by s.expires_on, i.name), '[]')
      from homebase.pantry_stock s join homebase.items i on i.id = s.item_id
     where s.household_id = h.id and s.deleted_at is null and s.expires_on in (p_day, p_day + 3)),
    'deadlines', (select coalesce(jsonb_agg(jsonb_build_object('title', f.title, 'cancel_by', f.cancel_by) order by f.cancel_by, f.title), '[]')
      from homebase.finance_entries f
     where f.household_id = h.id and f.deleted_at is null and f.kind = 'expense' and f.cancel_by in (p_day + 7, p_day + 30)
       and (f.ends_on is null or f.ends_on >= f.cancel_by))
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

-- Zugänge für die Serverfunktion (die Schnittstelle kennt nur das Schema homebase)
create function homebase.push_begin(p_ticket text) returns jsonb language sql volatile set search_path = ''
as $$ select homebase_private.push_begin(p_ticket); $$;
create function homebase.push_finish(p_user uuid, p_day date, p_gone text[], p_retry boolean) returns void language sql volatile set search_path = ''
as $$ select homebase_private.push_finish(p_user, p_day, p_gone, p_retry); $$;
create function homebase.push_test(p_session uuid) returns jsonb language sql volatile set search_path = ''
as $$ select homebase_private.push_test(p_session); $$;
create function homebase.push_keys() returns text language sql stable set search_path = ''
as $$ select homebase_private.push_keys(); $$;
create function homebase.push_keys_create(p_keys text) returns text language sql volatile set search_path = ''
as $$ select homebase_private.push_keys_create(p_keys); $$;


-- 6) Rechte: erst alles sperren, dann gezielt öffnen -------------------------------------------------------------
revoke execute on function
  homebase_private.push_register(text, text, text, boolean), homebase.push_register(text, text, text, boolean),
  homebase_private.push_unregister(), homebase.push_unregister(),
  homebase_private.push_session_user(uuid), homebase_private.push_due(), homebase_private.push_tick(),
  homebase_private.push_begin(text), homebase.push_begin(text),
  homebase_private.push_finish(uuid, date, text[], boolean), homebase.push_finish(uuid, date, text[], boolean),
  homebase_private.push_test(uuid), homebase.push_test(uuid),
  homebase_private.push_keys(), homebase.push_keys(),
  homebase_private.push_keys_create(text), homebase.push_keys_create(text),
  homebase.push_read(uuid, date)
from public, anon, authenticated, service_role;

-- Die App
grant execute on function
  homebase_private.push_register(text, text, text, boolean), homebase.push_register(text, text, text, boolean),
  homebase_private.push_unregister(), homebase.push_unregister()
to authenticated;
-- Die Serverfunktion
grant execute on function
  homebase_private.push_session_user(uuid),
  homebase_private.push_begin(text), homebase.push_begin(text),
  homebase_private.push_finish(uuid, date, text[], boolean), homebase.push_finish(uuid, date, text[], boolean),
  homebase_private.push_test(uuid), homebase.push_test(uuid),
  homebase_private.push_keys(), homebase.push_keys(),
  homebase_private.push_keys_create(text), homebase.push_keys_create(text),
  homebase.push_read(uuid, date)
to service_role;
-- push_due und push_tick: niemand. Sie laufen nur im Zeitplan der Datenbank


-- 7) Zeitplan: alle 5 Minuten. Mehr als dieser eine Befehl steht dort und in den Protokollen nicht ----------------
select cron.schedule('homebase-push', '*/5 * * * *', 'select homebase_private.push_tick()');

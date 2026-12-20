-- =====================================================================================================
-- 0012_einladungen (Phase 7b + 7c): Einladungen, Rollen, Mitglieder verwalten
--
--   1) Anzeigename je Mitgliedschaft (household_members.display_name, 1–50 Zeichen). So sehen die anderen
--      „Mama“ statt einer E-Mail-Adresse. E-Mail-Adressen anderer Mitglieder sind nie lesbar.
--   2) Einladungen (household_invitations): nur Eigentümer, nur für weitere Haushalte (nie den persönlichen),
--      Rolle Mitglied oder Gast, gültig 1, 7 oder 30 Tage, einmalig, zurückziehbar. Der Code (12 Zeichen aus
--      32 gut lesbaren Zeichen, ca. 60 Bit Zufall) entsteht auf dem Server und wird NUR einmal angezeigt;
--      gespeichert ist nur sein SHA-256-Hash. Höchstens 20 offene Einladungen je Haushalt.
--   3) Annehmen:
--      - angemeldet:      homebase.accept_invitation(code, anzeigename)
--      - neues Konto:     über die Serverfunktion homebase-join (supabase/functions/homebase-join), die mit dem
--                         Service-Role-Schlüssel zuerst homebase.check_invitation() und nach dem Anlegen des
--                         Kontos homebase.join_with_invitation() aufruft. Beide nur für service_role.
--   4) Fehlversuche begrenzen (gegen Durchprobieren): je Schlüssel (angemeldet: Nutzer-ID, neues Konto:
--      Hash der IP-Adresse) höchstens 5 Fehlversuche in 15 Minuten; über die Serverfunktion zusätzlich höchstens
--      10 Versuche je Stunde und IP, und über alle IP-Adressen zusammen höchstens 100 Fehlversuche je Stunde
--      (gilt nur für neue Konten; angemeldete Nutzer kann so niemand von außen aussperren). Danach
--      'too_many_attempts'. Bereits vergebene E-Mail-Adressen zählen als Fehlversuch (gegen Ausprobieren). Die Versuche liegen in homebase_private (nicht über die API erreichbar) und werden
--      nach einem Tag gelöscht.
--   5) Verwalten (nur Eigentümer): Rolle ändern, Mitglied entfernen. Jeder: austreten, eigenen Anzeigenamen
--      ändern. Immer mindestens ein Eigentümer; der persönliche Haushalt bleibt privat (keine Einladung, kein
--      Austritt, keine weiteren Mitglieder).
--   6) Schließt eine Lücke aus 0003 (Prüfagent 7a): Die eigene feste Mitgliedschafts-ID darf nur im
--      persönlichen Haushalt angelegt werden.
--
-- Muster wie 0011: Arbeit in security-definer-Funktionen in homebase_private, dünne Aufrufer in homebase.
-- Funktionen, die Fehlversuche zählen, melden ungültige Codes als Ergebnis {"error": "..."} statt als Fehler,
-- weil ein Fehler den gespeicherten Fehlversuch wieder zurücknehmen würde.
--
-- Unberührt: alle Inhalts-Tabellen (Einkauf, Vorrat, Katalog), households, profiles, Storage, vorhandene Daten
-- (display_name ist bei allen bisherigen Mitgliedschaften leer).
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Anzeigename je Mitgliedschaft
-- -----------------------------------------------------------------------------------------------------
alter table homebase.household_members
  add column display_name text check (display_name is null or char_length(display_name) between 1 and 50);


-- -----------------------------------------------------------------------------------------------------
-- 2) Einladungen
-- -----------------------------------------------------------------------------------------------------
create table homebase.household_invitations (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references homebase.households (id) on delete cascade,
  role         homebase.household_role not null check (role in ('member', 'guest')),
  code_hash    bytea not null unique,
  label        text check (label is null or char_length(label) between 1 and 50),  -- z. B. „für Mama“
  created_by   uuid references auth.users (id) on delete set null,  -- leer, wenn das Konto gelöscht ist (7e)
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  used_at      timestamptz,
  used_by      uuid references auth.users (id) on delete set null,
  revoked_at   timestamptz
);
create index household_invitations_household_idx on homebase.household_invitations (household_id, created_at);
create index household_invitations_created_by_idx on homebase.household_invitations (created_by);
create index household_invitations_used_by_idx    on homebase.household_invitations (used_by);

alter table homebase.household_invitations enable row level security;
revoke all on homebase.household_invitations from public, anon, authenticated;
-- Lesen ohne code_hash (Spaltenrecht). Anlegen/Ändern nur über die Funktionen.
grant select (id, household_id, role, label, created_by, created_at, expires_at, used_at, used_by, revoked_at)
  on homebase.household_invitations to authenticated;
grant all on homebase.household_invitations to service_role;

-- Nur Eigentümer des Haushalts sehen dessen Einladungen
create policy "household_invitations: lesen" on homebase.household_invitations for select to authenticated
  using ( (select homebase_private.is_household_owner(household_id)) );


-- -----------------------------------------------------------------------------------------------------
-- 3) Fehlversuche (nur intern)
-- -----------------------------------------------------------------------------------------------------
create table homebase_private.invitation_attempts (
  id     bigint generated always as identity primary key,
  key    text not null,                       -- 'user:<id>' oder 'ip:<sha256>'
  failed boolean not null,
  at     timestamptz not null default now()
);
create index invitation_attempts_key_idx on homebase_private.invitation_attempts (key, at);
create index invitation_attempts_at_idx  on homebase_private.invitation_attempts (at);
alter table homebase_private.invitation_attempts enable row level security;  -- keine Regeln = kein Zugriff
revoke all on homebase_private.invitation_attempts from public, anon, authenticated;


-- -----------------------------------------------------------------------------------------------------
-- 4) Hilfsfunktionen
-- -----------------------------------------------------------------------------------------------------

-- Code bereinigen: Groß, ohne Bindestriche/Leerzeichen. „abcd-efgh-jkmn“ → „ABCDEFGHJKMN“
create function homebase_private.normalize_invitation_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$ select upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); $$;

create function homebase_private.invitation_code_hash(p_code text)
returns bytea
language sql
immutable
set search_path = ''
as $$ select sha256(convert_to(homebase_private.normalize_invitation_code(p_code), 'UTF8')); $$;

-- Zu viele Versuche? p_limit_all: zusätzlich Obergrenze für alle Versuche (Serverfunktion)
create function homebase_private.too_many_attempts(p_key text, p_limit_all boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- gleichzeitige Versuche mit demselben Schlüssel nacheinander zählen
  perform pg_advisory_xact_lock(hashtext(p_key));
  delete from homebase_private.invitation_attempts where at < now() - interval '1 day';
  return (select count(*) from homebase_private.invitation_attempts a
           where a.key = p_key and a.failed and a.at > now() - interval '15 minutes') >= 5
      or (p_limit_all and (select count(*) from homebase_private.invitation_attempts a
           where a.key = p_key and a.at > now() - interval '1 hour') >= 10)
      or (p_limit_all and (select count(*) from homebase_private.invitation_attempts a
           where a.key like 'ip:%' and a.failed and a.at > now() - interval '1 hour') >= 100);
end;
$$;

-- Ist das Einlösen erlaubt? Rückgabe: ID der (gesperrten) Einladung oder Fehlerschlüssel. Zählt Fehlversuche.
-- Fehler: too_many_attempts, invalid_code (falsch, zurückgezogen, Haushalt gelöscht),
--         invitation_expired, invitation_used
create function homebase_private.find_invitation(p_code text, p_key text, p_limit_all boolean, p_user uuid,
                                                 out inv_id uuid, out err text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  norm text := homebase_private.normalize_invitation_code(p_code);
  inv  homebase.household_invitations;
begin
  if homebase_private.too_many_attempts(p_key, p_limit_all) then
    err := 'too_many_attempts';
    return;
  end if;
  if p_limit_all then
    insert into homebase_private.invitation_attempts (key, failed) values (p_key, false);
  end if;

  if norm ~ '^[A-HJ-NP-Z2-9]{12}$' then
    select i.* into inv from homebase.household_invitations i
     where i.code_hash = homebase_private.invitation_code_hash(norm)
     for update;
  end if;
  if inv.id is null then
    insert into homebase_private.invitation_attempts (key, failed) values (p_key, true);
    err := 'invalid_code';
    return;
  end if;

  if inv.revoked_at is not null
     or not exists (select 1 from homebase.households h where h.id = inv.household_id and h.deleted_at is null)
     or homebase_private.is_personal_household(inv.household_id) then
    err := 'invalid_code';
  elsif inv.used_at is not null and not (
          inv.used_by = p_user and exists (
            select 1 from homebase.household_members m
             where m.household_id = inv.household_id and m.user_id = p_user and m.deleted_at is null)) then
    -- verbraucht; nur wer damit beigetreten und noch Mitglied ist, bekommt „schon Mitglied“.
    -- Wer entfernt wurde oder ausgetreten ist, kommt mit dem alten Code NICHT wieder hinein.
    err := 'invitation_used';
  elsif inv.used_at is null and inv.expires_at <= now() then
    err := 'invitation_expired';
  end if;
  if err is null then
    inv_id := inv.id;
  end if;
end;
$$;

-- Einlösen für einen Nutzer (angemeldet oder gerade über homebase-join angelegt)
-- Rückgabe: {"household_id", "household_name", "role", "already_member"} oder {"error": "..."}
create function homebase_private.redeem_invitation(p_code text, p_user uuid, p_display_name text,
                                                   p_key text, p_limit_all boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  clean  text := btrim(coalesce(p_display_name, ''));
  inv_id uuid;
  inv    homebase.household_invitations;
  err    text;
  mem   homebase.household_members;
  hname text;
begin
  if p_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if char_length(clean) not between 1 and 50 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;

  select f.inv_id, f.err into inv_id, err from homebase_private.find_invitation(p_code, p_key, p_limit_all, p_user) f;
  if err is not null then
    return jsonb_build_object('error', err);
  end if;
  select i.* into inv from homebase.household_invitations i where i.id = inv_id;  -- schon gesperrt
  select h.name into hname from homebase.households h where h.id = inv.household_id;

  select m.* into mem from homebase.household_members m
   where m.household_id = inv.household_id and m.user_id = p_user;

  -- Schon Mitglied (z. B. Link zweimal geöffnet): nichts verbrauchen, nichts ändern
  if mem.id is not null and mem.deleted_at is null then
    return jsonb_build_object('household_id', inv.household_id, 'household_name', hname,
                              'role', mem.role, 'already_member', true);
  end if;

  if mem.id is not null then
    -- Früher schon einmal Mitglied (ausgetreten/entfernt): dieselbe Zeile wieder aktivieren
    update homebase.household_members
       set role = inv.role, display_name = clean, deleted_at = null,
           updated_at = greatest(now(), updated_at + interval '1 millisecond')
     where id = mem.id;
  else
    insert into homebase.household_members (id, household_id, user_id, role, display_name, created_by, updated_at)
      values (gen_random_uuid(), inv.household_id, p_user, inv.role, clean, p_user, now());
  end if;

  update homebase.household_invitations set used_at = now(), used_by = p_user where id = inv.id;
  return jsonb_build_object('household_id', inv.household_id, 'household_name', hname,
                            'role', inv.role, 'already_member', false);
end;
$$;

-- Zahl der aktiven Eigentümer eines Haushalts
create function homebase_private.owner_count(hid uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from homebase.household_members m
   where m.household_id = hid and m.role = 'owner' and m.deleted_at is null;
$$;


-- -----------------------------------------------------------------------------------------------------
-- 5) Einladungen anlegen und zurückziehen (nur Eigentümer)
-- -----------------------------------------------------------------------------------------------------
-- Rückgabe: {"id", "code", "expires_at"}. Der Code ist danach nirgends mehr lesbar.
create function homebase_private.create_invitation(p_household_id uuid, p_role homebase.household_role,
                                                   p_days integer, p_label text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid      uuid := (select auth.uid());
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  -- 32 Zeichen, ohne 0/O und 1/I
  bytes    bytea;
  code     text := '';
  clean    text := nullif(btrim(coalesce(p_label, '')), '');
  inv_id   uuid;
  expires  timestamptz;
  i        integer;
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if not homebase_private.is_household_owner(p_household_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if homebase_private.is_personal_household(p_household_id) then
    raise exception 'personal_household' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('member', 'guest') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  if p_days is null or p_days not in (1, 7, 30) then
    raise exception 'invalid_days' using errcode = '22023';
  end if;
  if clean is not null and char_length(clean) > 50 then
    raise exception 'invalid_label' using errcode = '22023';
  end if;
  if (select count(*) from homebase.household_invitations v
       where v.household_id = p_household_id and v.used_at is null and v.revoked_at is null
         and v.expires_at > now()) >= 20 then
    raise exception 'too_many_invitations' using errcode = '54000';
  end if;

  -- 12 zufällige Zeichen: 256 ist durch 32 teilbar, also gleich verteilt
  bytes := extensions.gen_random_bytes(12);
  for i in 0..11 loop
    code := code || substr(alphabet, get_byte(bytes, i) % 32 + 1, 1);
  end loop;
  expires := now() + make_interval(days => p_days);

  insert into homebase.household_invitations (household_id, role, code_hash, label, created_by, expires_at)
    values (p_household_id, p_role, homebase_private.invitation_code_hash(code), clean, uid, expires)
    returning id into inv_id;
  return jsonb_build_object('id', inv_id, 'code', code, 'expires_at', expires);
end;
$$;

create function homebase_private.revoke_invitation(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  hid uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  select v.household_id into hid from homebase.household_invitations v where v.id = p_id;
  if hid is null or not homebase_private.is_household_owner(hid) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  update homebase.household_invitations set revoked_at = now()
   where id = p_id and used_at is null and revoked_at is null;
end;
$$;


-- -----------------------------------------------------------------------------------------------------
-- 6) Einladung annehmen
-- -----------------------------------------------------------------------------------------------------
-- angemeldet
create function homebase_private.accept_invitation(p_code text, p_display_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  return homebase_private.redeem_invitation(p_code, uid, p_display_name, 'user:' || uid::text, false);
end;
$$;

-- nur Serverfunktion homebase-join: Code prüfen, BEVOR ein Konto angelegt wird
-- Rückgabe: {"household_name"} oder {"error": "..."}
create function homebase_private.check_invitation(p_code text, p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  inv_id uuid;
  err    text;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^ip:[0-9a-f]{64}$' then
    raise exception 'invalid_key' using errcode = '22023';
  end if;
  select f.inv_id, f.err into inv_id, err from homebase_private.find_invitation(p_code, p_key, true, null) f;
  if err is not null then
    return jsonb_build_object('error', err);
  end if;
  return jsonb_build_object('household_name', (select h.name from homebase.households h
    join homebase.household_invitations i on i.household_id = h.id where i.id = inv_id));
end;
$$;

-- nur Serverfunktion homebase-join: das gerade angelegte Konto eintragen
create function homebase_private.join_with_invitation(p_code text, p_user_id uuid, p_display_name text, p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^ip:[0-9a-f]{64}$' then
    raise exception 'invalid_key' using errcode = '22023';
  end if;
  -- nur ganz neue Konten (höchstens 10 Minuten alt), damit niemand so ein fremdes Konto einträgt
  if not exists (select 1 from auth.users u where u.id = p_user_id and u.created_at > now() - interval '10 minutes') then
    raise exception 'invalid_user' using errcode = '22023';
  end if;
  -- p_limit_all = false: der Versuch wurde in check_invitation schon gezählt
  return homebase_private.redeem_invitation(p_code, p_user_id, p_display_name, p_key, false);
end;
$$;


-- nur Serverfunktion homebase-join: Fehlversuch nachtragen (z. B. E-Mail-Adresse schon vergeben)
create function homebase_private.note_join_failure(p_key text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_key is null or p_key !~ '^ip:[0-9a-f]{64}$' then
    raise exception 'invalid_key' using errcode = '22023';
  end if;
  insert into homebase_private.invitation_attempts (key, failed) values (p_key, true);
end;
$$;


-- -----------------------------------------------------------------------------------------------------
-- 7) Mitglieder verwalten
-- -----------------------------------------------------------------------------------------------------
-- Rolle ändern (nur Eigentümer, nie den letzten Eigentümer herabstufen)
create function homebase_private.set_member_role(p_member_id uuid, p_role homebase.household_role)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  mem homebase.household_members;
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if p_role is null then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  -- Sperre je Haushalt ZUERST: gleichzeitige Rollenänderungen laufen nacheinander, danach frisch prüfen
  perform 1 from homebase.households h
   where h.id = (select m.household_id from homebase.household_members m where m.id = p_member_id)
   for update;
  select m.* into mem from homebase.household_members m where m.id = p_member_id and m.deleted_at is null;
  if mem.id is null or not homebase_private.is_household_owner(mem.household_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if homebase_private.is_personal_household(mem.household_id) then
    raise exception 'personal_household' using errcode = '42501';
  end if;
  if mem.role = p_role then
    return;
  end if;
  if mem.role = 'owner' and homebase_private.owner_count(mem.household_id) <= 1 then
    raise exception 'last_owner' using errcode = '42501';
  end if;
  update homebase.household_members
     set role = p_role, updated_at = greatest(now(), updated_at + interval '1 millisecond')
   where id = p_member_id;
end;
$$;

-- Mitglied entfernen (nur Eigentümer, nicht sich selbst: dafür gibt es „Austreten“)
create function homebase_private.remove_member(p_member_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  mem homebase.household_members;
begin
  if (select auth.uid()) is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  -- Sperre je Haushalt zuerst (zwei Eigentümer, die sich gegenseitig entfernen, laufen nacheinander)
  perform 1 from homebase.households h
   where h.id = (select m.household_id from homebase.household_members m where m.id = p_member_id)
   for update;
  select m.* into mem from homebase.household_members m where m.id = p_member_id and m.deleted_at is null;
  if mem.id is null or not homebase_private.is_household_owner(mem.household_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if homebase_private.is_personal_household(mem.household_id) then
    raise exception 'personal_household' using errcode = '42501';
  end if;
  if mem.user_id = (select auth.uid()) then
    raise exception 'is_self' using errcode = '42501';
  end if;
  if mem.role = 'owner' and homebase_private.owner_count(mem.household_id) <= 1 then
    raise exception 'last_owner' using errcode = '42501';
  end if;
  update homebase.household_members
     set deleted_at = now(), updated_at = greatest(now(), updated_at + interval '1 millisecond')
   where id = p_member_id;
  update homebase.profiles
     set default_household_id = null, updated_at = greatest(now(), updated_at + interval '1 millisecond')
   where id = mem.user_id and default_household_id = mem.household_id;
end;
$$;

-- Austreten (jeder; der letzte Eigentümer erst, wenn ein anderer Eigentümer ist; allein → Haushalt löschen)
create function homebase_private.leave_household(p_household_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  mem homebase.household_members;
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  select m.* into mem from homebase.household_members m
   where m.household_id = p_household_id and m.user_id = uid and m.deleted_at is null;
  if mem.id is null then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if homebase_private.is_personal_household(p_household_id) then
    raise exception 'personal_household' using errcode = '42501';
  end if;
  perform 1 from homebase.households h where h.id = p_household_id for update;
  if mem.role = 'owner' and homebase_private.owner_count(p_household_id) <= 1 then
    if exists (select 1 from homebase.household_members m
                where m.household_id = p_household_id and m.deleted_at is null and m.user_id <> uid) then
      raise exception 'last_owner' using errcode = '42501';
    end if;
    raise exception 'last_member' using errcode = '42501';
  end if;
  update homebase.household_members
     set deleted_at = now(), updated_at = greatest(now(), updated_at + interval '1 millisecond')
   where id = mem.id;
  update homebase.profiles
     set default_household_id = null, updated_at = greatest(now(), updated_at + interval '1 millisecond')
   where id = uid and default_household_id = p_household_id;
end;
$$;

-- Eigenen Anzeigenamen in einem Haushalt ändern
create function homebase_private.set_display_name(p_household_id uuid, p_name text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid   uuid := (select auth.uid());
  clean text := btrim(coalesce(p_name, ''));
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if char_length(clean) not between 1 and 50 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  update homebase.household_members
     set display_name = clean, updated_at = greatest(now(), updated_at + interval '1 millisecond')
   where household_id = p_household_id and user_id = uid and deleted_at is null;
  if not found then
    raise exception 'not_member' using errcode = '42501';
  end if;
end;
$$;


-- -----------------------------------------------------------------------------------------------------
-- 8) Ausführungsrechte
-- -----------------------------------------------------------------------------------------------------
revoke execute on function
  homebase_private.normalize_invitation_code(text),
  homebase_private.invitation_code_hash(text),
  homebase_private.too_many_attempts(text, boolean),
  homebase_private.find_invitation(text, text, boolean, uuid),
  homebase_private.redeem_invitation(text, uuid, text, text, boolean),
  homebase_private.owner_count(uuid),
  homebase_private.create_invitation(uuid, homebase.household_role, integer, text),
  homebase_private.revoke_invitation(uuid),
  homebase_private.accept_invitation(text, text),
  homebase_private.check_invitation(text, text),
  homebase_private.join_with_invitation(text, uuid, text, text),
  homebase_private.note_join_failure(text),
  homebase_private.set_member_role(uuid, homebase.household_role),
  homebase_private.remove_member(uuid),
  homebase_private.leave_household(uuid),
  homebase_private.set_display_name(uuid, text)
from public, anon, authenticated;

-- Für angemeldete Nutzer (über die Aufrufer unten)
grant execute on function
  homebase_private.create_invitation(uuid, homebase.household_role, integer, text),
  homebase_private.revoke_invitation(uuid),
  homebase_private.accept_invitation(text, text),
  homebase_private.set_member_role(uuid, homebase.household_role),
  homebase_private.remove_member(uuid),
  homebase_private.leave_household(uuid),
  homebase_private.set_display_name(uuid, text)
to authenticated;

-- Alles für service_role (Serverfunktion homebase-join)
grant execute on function
  homebase_private.normalize_invitation_code(text),
  homebase_private.invitation_code_hash(text),
  homebase_private.too_many_attempts(text, boolean),
  homebase_private.find_invitation(text, text, boolean, uuid),
  homebase_private.redeem_invitation(text, uuid, text, text, boolean),
  homebase_private.owner_count(uuid),
  homebase_private.create_invitation(uuid, homebase.household_role, integer, text),
  homebase_private.revoke_invitation(uuid),
  homebase_private.accept_invitation(text, text),
  homebase_private.check_invitation(text, text),
  homebase_private.join_with_invitation(text, uuid, text, text),
  homebase_private.note_join_failure(text),
  homebase_private.set_member_role(uuid, homebase.household_role),
  homebase_private.remove_member(uuid),
  homebase_private.leave_household(uuid),
  homebase_private.set_display_name(uuid, text)
to service_role;


-- -----------------------------------------------------------------------------------------------------
-- 9) Aufrufer für die App bzw. die Serverfunktion (RPC), security invoker
-- -----------------------------------------------------------------------------------------------------
create function homebase.create_invitation(p_household_id uuid, p_role homebase.household_role, p_days integer, p_label text)
returns jsonb language sql security invoker set search_path = ''
as $$ select homebase_private.create_invitation(p_household_id, p_role, p_days, p_label); $$;

create function homebase.revoke_invitation(p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select homebase_private.revoke_invitation(p_id); $$;

create function homebase.accept_invitation(p_code text, p_display_name text)
returns jsonb language sql security invoker set search_path = ''
as $$ select homebase_private.accept_invitation(p_code, p_display_name); $$;

create function homebase.set_member_role(p_member_id uuid, p_role homebase.household_role)
returns void language sql security invoker set search_path = ''
as $$ select homebase_private.set_member_role(p_member_id, p_role); $$;

create function homebase.remove_member(p_member_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select homebase_private.remove_member(p_member_id); $$;

create function homebase.leave_household(p_household_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select homebase_private.leave_household(p_household_id); $$;

create function homebase.set_display_name(p_household_id uuid, p_name text)
returns void language sql security invoker set search_path = ''
as $$ select homebase_private.set_display_name(p_household_id, p_name); $$;

create function homebase.check_invitation(p_code text, p_key text)
returns jsonb language sql security invoker set search_path = ''
as $$ select homebase_private.check_invitation(p_code, p_key); $$;

create function homebase.join_with_invitation(p_code text, p_user_id uuid, p_display_name text, p_key text)
returns jsonb language sql security invoker set search_path = ''
as $$ select homebase_private.join_with_invitation(p_code, p_user_id, p_display_name, p_key); $$;

create function homebase.note_join_failure(p_key text)
returns void language sql security invoker set search_path = ''
as $$ select homebase_private.note_join_failure(p_key); $$;

revoke execute on function
  homebase.create_invitation(uuid, homebase.household_role, integer, text),
  homebase.revoke_invitation(uuid),
  homebase.accept_invitation(text, text),
  homebase.set_member_role(uuid, homebase.household_role),
  homebase.remove_member(uuid),
  homebase.leave_household(uuid),
  homebase.set_display_name(uuid, text),
  homebase.check_invitation(text, text),
  homebase.join_with_invitation(text, uuid, text, text),
  homebase.note_join_failure(text)
from public, anon, authenticated;

grant execute on function
  homebase.create_invitation(uuid, homebase.household_role, integer, text),
  homebase.revoke_invitation(uuid),
  homebase.accept_invitation(text, text),
  homebase.set_member_role(uuid, homebase.household_role),
  homebase.remove_member(uuid),
  homebase.leave_household(uuid),
  homebase.set_display_name(uuid, text)
to authenticated, service_role;

-- nur für die Serverfunktion
grant execute on function
  homebase.check_invitation(text, text),
  homebase.join_with_invitation(text, uuid, text, text),
  homebase.note_join_failure(text)
to service_role;


-- -----------------------------------------------------------------------------------------------------
-- 10) Lücke aus 0003: eigene feste Mitgliedschafts-ID nur im persönlichen Haushalt
-- -----------------------------------------------------------------------------------------------------
drop policy "household_members: anlegen" on homebase.household_members;
create policy "household_members: anlegen" on homebase.household_members for insert to authenticated
  with check (
    id = (select homebase_private.personal_membership_id())
    and household_id = (select homebase_private.personal_household_id())
    and user_id = (select auth.uid())
    and created_by = (select auth.uid())
    and role = 'owner'
    and (select homebase_private.is_household_creator(household_id))
  );

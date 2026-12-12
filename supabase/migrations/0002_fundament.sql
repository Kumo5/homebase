-- =====================================================================================================
-- 0002 Fundament (Phase 1b)
-- Tabellen households, household_members, profiles mit RLS, Rechte-Funktionen, Indizes, Sync-Trigger.
-- Konzept: docs/DATENBANK.md (Abschnitte 2–4)
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Tabellen
-- -----------------------------------------------------------------------------------------------------

-- Haushalt. Beim ersten Login legt die App den persönlichen Haushalt mit FESTER ID an
-- (UUID v5 aus der Nutzer-ID, siehe homebase_private.personal_household_id()).
create table homebase.households (
  id                uuid primary key,
  name              text not null check (char_length(name) between 1 and 100),
  -- kein cascade: Konto löschen räumt in Phase 7 ausdrücklich auf (docs/DATENBANK.md, Abschnitt 7)
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp()
);

-- Wer gehört zu welchem Haushalt, mit welcher Rolle.
create table homebase.household_members (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  user_id           uuid not null references auth.users (id) on delete cascade,
  role              homebase.household_role not null,
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  unique (household_id, user_id)
);

-- Ein Profil je Nutzer.
create table homebase.profiles (
  id                   uuid primary key references auth.users (id) on delete cascade,
  display_name         text check (char_length(display_name) <= 100),
  default_household_id uuid references homebase.households (id) on delete set null,
  settings             jsonb not null default '{}'::jsonb,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  server_updated_at    timestamptz not null default clock_timestamp()
);


-- -----------------------------------------------------------------------------------------------------
-- 2) Indizes: Sync-Download (server_updated_at) und Fremdschlüssel (vom Performance-Advisor verlangt)
-- -----------------------------------------------------------------------------------------------------
create index households_server_updated_at_idx        on homebase.households (server_updated_at, id);
create index households_created_by_idx               on homebase.households (created_by);
create index household_members_household_sync_idx    on homebase.household_members (household_id, server_updated_at);
create index household_members_user_id_idx           on homebase.household_members (user_id);
create index household_members_created_by_idx        on homebase.household_members (created_by);
create index profiles_default_household_id_idx       on homebase.profiles (default_household_id);


-- -----------------------------------------------------------------------------------------------------
-- 3) Sync-Trigger (Funktion aus 0001). Die Argumente sind die Spalten, die sich nie ändern dürfen.
-- -----------------------------------------------------------------------------------------------------
create trigger households_sync before insert or update on homebase.households
  for each row execute function homebase_private.sync_before_write('created_by', 'created_at');

create trigger household_members_sync before insert or update on homebase.household_members
  for each row execute function homebase_private.sync_before_write('household_id', 'user_id', 'created_by', 'created_at');

create trigger profiles_sync before insert or update on homebase.profiles
  for each row execute function homebase_private.sync_before_write('created_at');


-- -----------------------------------------------------------------------------------------------------
-- 4) Rechte-Funktionen (security definer: dürfen household_members lesen, ohne selbst an RLS zu scheitern)
--    In Regeln immer als (select homebase_private.…(…)) aufrufen, dann rechnet Postgres sie nur einmal.
-- -----------------------------------------------------------------------------------------------------

-- Feste ID des persönlichen Haushalts. Der Namensraum steht genauso in
-- src/shared/household/ids.ts und darf nie geändert werden.
create function homebase_private.personal_household_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989'::uuid, (select auth.uid())::text || ':personal');
$$;

create function homebase_private.is_household_member(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from homebase.household_members m
    where m.household_id = hid and m.user_id = (select auth.uid()) and m.deleted_at is null
  );
$$;

create function homebase_private.can_write(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from homebase.household_members m
    where m.household_id = hid and m.user_id = (select auth.uid()) and m.deleted_at is null
      and m.role in ('owner', 'member')
  );
$$;

create function homebase_private.is_household_owner(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from homebase.household_members m
    where m.household_id = hid and m.user_id = (select auth.uid()) and m.deleted_at is null
      and m.role = 'owner'
  );
$$;

create function homebase_private.is_household_creator(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from homebase.households h
    where h.id = hid and h.created_by = (select auth.uid())
  );
$$;

revoke execute on all functions in schema homebase_private from public, anon;
grant execute on function
  homebase_private.personal_household_id(),
  homebase_private.is_household_member(uuid),
  homebase_private.can_write(uuid),
  homebase_private.is_household_owner(uuid),
  homebase_private.is_household_creator(uuid)
to authenticated, service_role;


-- -----------------------------------------------------------------------------------------------------
-- 5) Tabellenrechte: nur angemeldete Nutzer, nur lesen/anlegen/ändern. KEIN delete (Löschen = deleted_at).
-- -----------------------------------------------------------------------------------------------------
revoke all on homebase.households, homebase.household_members, homebase.profiles from public, anon, authenticated;
grant select, insert, update on homebase.households, homebase.household_members, homebase.profiles to authenticated;
grant all on homebase.households, homebase.household_members, homebase.profiles to service_role;


-- -----------------------------------------------------------------------------------------------------
-- 6) Row Level Security. Ausdrücklich einschalten: der Auto-RLS-Trigger des Projekts wirkt nur auf "public".
-- -----------------------------------------------------------------------------------------------------
alter table homebase.households        enable row level security;
alter table homebase.household_members enable row level security;
alter table homebase.profiles          enable row level security;

-- households -------------------------------------------------------------------------------------------
-- Lesen: Mitglieder; zusätzlich der Ersteller (damit das allererste Anlegen samt Rückgabe funktioniert).
create policy "households: lesen" on homebase.households for select to authenticated
  using ( created_by = (select auth.uid()) or (select homebase_private.is_household_member(id)) );

-- Anlegen: nur der eigene persönliche Haushalt mit seiner festen ID.
-- So kann niemand die Haushalts-ID eines anderen Nutzers vorab belegen.
create policy "households: anlegen" on homebase.households for insert to authenticated
  with check ( created_by = (select auth.uid()) and id = (select homebase_private.personal_household_id()) );

-- Ändern: Eigentümer (bzw. Ersteller, falls die Mitgliedschaft noch nicht hochgeladen ist).
create policy "households: ändern" on homebase.households for update to authenticated
  using      ( created_by = (select auth.uid()) or (select homebase_private.is_household_owner(id)) )
  with check ( created_by = (select auth.uid()) or (select homebase_private.is_household_owner(id)) );

-- household_members ------------------------------------------------------------------------------------
-- Lesen: Mitglieder desselben Haushalts und die eigene Mitgliedschaft.
create policy "household_members: lesen" on homebase.household_members for select to authenticated
  using ( user_id = (select auth.uid()) or (select homebase_private.is_household_member(household_id)) );

-- Anlegen: nur sich selbst, nur als Eigentümer, nur im selbst angelegten Haushalt.
-- Weitere Mitglieder kommen erst in Phase 7 über Einladungen dazu.
create policy "household_members: anlegen" on homebase.household_members for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and created_by = (select auth.uid())
    and role = 'owner'
    and (select homebase_private.is_household_creator(household_id))
  );

-- Ändern: Eigentümer des Haushalts (in Phase 1b nur das erneute Hochladen der eigenen Mitgliedschaft).
create policy "household_members: ändern" on homebase.household_members for update to authenticated
  using      ( (select homebase_private.is_household_owner(household_id)) )
  with check ( (select homebase_private.is_household_owner(household_id)) );

-- profiles ---------------------------------------------------------------------------------------------
-- Nur das eigene Profil (Anzeigenamen anderer Mitglieder folgen in Phase 7).
create policy "profiles: lesen" on homebase.profiles for select to authenticated
  using ( id = (select auth.uid()) );

create policy "profiles: anlegen" on homebase.profiles for insert to authenticated
  with check ( id = (select auth.uid()) );

create policy "profiles: ändern" on homebase.profiles for update to authenticated
  using      ( id = (select auth.uid()) )
  with check ( id = (select auth.uid()) );

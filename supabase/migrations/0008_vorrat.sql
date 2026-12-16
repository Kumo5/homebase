-- =====================================================================================================
-- 0008 Vorrat (Phase 4a)
-- Tabellen storage_locations (Lagerorte) und pantry_stock (Posten im Vorrat).
-- Konzept: docs/DATENBANK.md Abschnitt 5 („Vorrat“).
--
-- Entscheidungen (mit dem Nutzer, 2026-12-16):
--   * Posten statt Gesamtzahl: Jeder Kauf ist eine eigene Zeile mit Menge, Lagerort und Ablaufdatum,
--     damit zwei Packungen mit verschiedenen Daten unterscheidbar bleiben.
--   * Die Artikel kommen aus der gemeinsamen Tabelle items (kein eigener Produktkatalog, keine Doppeleinträge).
--   * Lagerort-Vorlagen (Kühlschrank, Gefrierschrank, Vorratsschrank, Keller) bekommen in der App feste IDs
--     (UUID v5 aus Haushalt + Schlüssel) wie die Kategorien, damit zwei Geräte sie nicht doppelt anlegen.
--   * Lagerort darf leer sein („ohne Lagerort“). Wird ein Lagerort gelöscht (deleted_at), zeigen seine
--     Posten in der App unter „ohne Lagerort“; nichts verwaist, nichts wird umgeschrieben.
--   * Menge darf leer sein („vorhanden“, z. B. Salz). Ist sie angegeben, dann größer als 0.
--   * „Aufgebraucht“ = deleted_at (Soft Delete wie überall).
--   * Gemeinsam im Haushalt, nichts Privates → keine Spalte "visibility" (wie beim Einkauf).
--   * Der Mindestbestand (Tabelle pantry_minimums) kommt erst mit Phase 4b in einer eigenen Migration.
--
-- Nur neue Tabellen, Indizes, Trigger, Rechte und Regeln. Bestehende Tabellen und Daten bleiben unverändert.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Tabellen
--    Pflichtspalten wie überall (docs/DATENBANK.md, Abschnitt 2). "unique (household_id, id)" ist nötig,
--    damit andere Tabellen mit (household_id, …_id) darauf verweisen können.
-- -----------------------------------------------------------------------------------------------------

-- Lagerorte (z. B. "Kühlschrank"), Reihenfolge frei sortierbar.
create table homebase.storage_locations (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 50),
  sort_order        integer not null default 0,
  icon              text check (char_length(icon) <= 40),
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  unique (household_id, id)
);

-- Posten im Vorrat. Alle Verweise (Artikel, Lagerort) bleiben im SELBEN Haushalt
-- (zusammengesetzte Fremdschlüssel wie beim Einkauf).
create table homebase.pantry_stock (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  item_id           uuid not null,
  location_id       uuid,
  quantity          numeric check (quantity > 0 and quantity <= 100000),
  unit              text check (char_length(unit) between 1 and 20),
  expires_on        date check (expires_on between '2000-01-01' and '2199-12-31'),
  note              text check (char_length(note) <= 200),
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  foreign key (household_id, item_id)     references homebase.items (household_id, id),
  foreign key (household_id, location_id) references homebase.storage_locations (household_id, id)
);


-- -----------------------------------------------------------------------------------------------------
-- 2) Indizes: Sync-Download (household_id, server_updated_at) und Fremdschlüssel
-- -----------------------------------------------------------------------------------------------------
create index storage_locations_household_sync_idx on homebase.storage_locations (household_id, server_updated_at);
create index storage_locations_created_by_idx     on homebase.storage_locations (created_by);
create index pantry_stock_household_sync_idx      on homebase.pantry_stock (household_id, server_updated_at);
create index pantry_stock_created_by_idx          on homebase.pantry_stock (created_by);
create index pantry_stock_item_idx                on homebase.pantry_stock (household_id, item_id);
create index pantry_stock_location_idx            on homebase.pantry_stock (household_id, location_id);


-- -----------------------------------------------------------------------------------------------------
-- 3) Sync-Trigger (Funktion aus 0001/0003): household_id, created_by, created_at unveränderlich
-- -----------------------------------------------------------------------------------------------------
create trigger storage_locations_sync before insert or update on homebase.storage_locations
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');

create trigger pantry_stock_sync before insert or update on homebase.pantry_stock
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');


-- -----------------------------------------------------------------------------------------------------
-- 4) Tabellenrechte: nur angemeldete Nutzer, nur lesen/anlegen/ändern. KEIN delete (Löschen = deleted_at).
-- -----------------------------------------------------------------------------------------------------
revoke all on homebase.storage_locations, homebase.pantry_stock from public, anon, authenticated;
grant select, insert, update on homebase.storage_locations, homebase.pantry_stock to authenticated;
grant all on homebase.storage_locations, homebase.pantry_stock to service_role;


-- -----------------------------------------------------------------------------------------------------
-- 5) Row Level Security nach der Vorlage (docs/DATENBANK.md, Abschnitt 4), ohne visibility-Teil.
--    Lesen: Mitglied des Haushalts (jede Rolle). Anlegen/Ändern: Eigentümer oder Mitglied (nicht Gast).
-- -----------------------------------------------------------------------------------------------------
alter table homebase.storage_locations enable row level security;
alter table homebase.pantry_stock      enable row level security;

-- storage_locations
create policy "storage_locations: lesen" on homebase.storage_locations for select to authenticated
  using ( (select homebase_private.is_household_member(household_id)) );
create policy "storage_locations: anlegen" on homebase.storage_locations for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "storage_locations: ändern" on homebase.storage_locations for update to authenticated
  using      ( (select homebase_private.can_write(household_id)) )
  with check ( (select homebase_private.can_write(household_id)) );

-- pantry_stock
create policy "pantry_stock: lesen" on homebase.pantry_stock for select to authenticated
  using ( (select homebase_private.is_household_member(household_id)) );
create policy "pantry_stock: anlegen" on homebase.pantry_stock for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "pantry_stock: ändern" on homebase.pantry_stock for update to authenticated
  using      ( (select homebase_private.can_write(household_id)) )
  with check ( (select homebase_private.can_write(household_id)) );

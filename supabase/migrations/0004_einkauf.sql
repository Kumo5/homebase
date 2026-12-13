-- =====================================================================================================
-- 0004 Einkauf (Phase 3a)
-- Tabellen categories, stores, items (bekannte Artikel), shopping_lists, shopping_list_entries.
-- Konzept: docs/DATENBANK.md (Abschnitte 2, 4 und 5).
--
-- Entscheidungen (mit dem Nutzer, 2026-12-13):
--   * Privat = eigener Haushalt. Beim Einkauf ist im Haushalt alles gemeinsam → keine Spalte "visibility".
--   * Alle Verweise (Eintrag → Liste, Artikel, Kategorie, Geschäft; Artikel → Kategorie) bleiben im
--     SELBEN Haushalt. Das prüft die Datenbank selbst über zusammengesetzte Fremdschlüssel
--     (household_id, …_id). Wichtig für später gemeinsame Familienhaushalte.
--   * Bekannte Artikel haben eine FESTE ID aus Haushalt + Name (UUID v5). Zwei Geräte, die offline
--     "Milch" anlegen, erzeugen dieselbe Zeile statt eines Duplikats. name_key ist unveränderlich
--     (Umbenennen nur bei kleinen Korrekturen am Anzeigenamen).
--
-- Nur neue Tabellen, Indizes, Trigger, Rechte und Regeln. Bestehende Tabellen und Daten bleiben unverändert.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Tabellen
--    Pflichtspalten wie überall (docs/DATENBANK.md, Abschnitt 2). "unique (household_id, id)" ist nötig,
--    damit andere Tabellen mit (household_id, …_id) darauf verweisen können.
-- -----------------------------------------------------------------------------------------------------

-- Kategorien der Artikel (z. B. "Obst & Gemüse"), Reihenfolge wie im Supermarkt.
-- Die vorbelegten Kategorien bekommen in der App feste IDs (UUID v5 aus Haushalt + Schlüssel),
-- damit zwei Geräte sie nicht doppelt anlegen.
create table homebase.categories (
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

-- Geschäfte (z. B. "dm", "Wochenmarkt"). In 3a nur angelegt; Oberfläche dazu folgt in 3b.
create table homebase.stores (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 50),
  sort_order        integer not null default 0,
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  unique (household_id, id)
);

-- Bekannte Artikel (gemeinsam für Einkauf, später Vorrat und Rezepte).
-- name     = Anzeigename ("Milch"), name_key = Suchschlüssel ("milch": klein, ohne doppelte Leerzeichen).
-- Die ID MUSS uuid_v5(<Namensraum>, household_id || ':item:' || name_key) sein (gleiche Formel wie in
-- src/shared/catalog/ids.ts). Die Prüfung unten verhindert, dass ein fehlerhaftes Gerät Duplikate erzeugt.
create table homebase.items (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 100),
  name_key          text not null check (char_length(name_key) between 1 and 100),
  category_id       uuid,
  default_quantity  numeric check (default_quantity > 0 and default_quantity <= 100000),
  default_unit      text check (char_length(default_unit) between 1 and 20),
  is_favorite       boolean not null default false,
  use_count         integer not null default 0 check (use_count >= 0),
  last_used_at      timestamptz,
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  unique (household_id, id),
  -- Damit ist (household_id, name_key) automatisch eindeutig: gleicher Name → gleiche ID.
  constraint items_feste_id check (
    id = extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989'::uuid,
                                     household_id::text || ':item:' || name_key)
  ),
  foreign key (household_id, category_id) references homebase.categories (household_id, id)
);

-- Einkaufslisten.
create table homebase.shopping_lists (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 60),
  sort_order        integer not null default 0,
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  unique (household_id, id)
);

-- Einträge auf einer Liste. Name kommt vom Artikel; Kategorie und Geschäft sind je Eintrag änderbar.
-- checked_at/checked_by: abgehakt (wann, von wem). "Einkauf abschließen" setzt deleted_at.
create table homebase.shopping_list_entries (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  list_id           uuid not null,
  item_id           uuid not null,
  quantity          numeric check (quantity > 0 and quantity <= 100000),
  unit              text check (char_length(unit) between 1 and 20),
  note              text check (char_length(note) <= 200),
  category_id       uuid,
  store_id          uuid,
  checked_at        timestamptz,
  checked_by        uuid references auth.users (id) on delete set null,
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  foreign key (household_id, list_id)     references homebase.shopping_lists (household_id, id),
  foreign key (household_id, item_id)     references homebase.items (household_id, id),
  foreign key (household_id, category_id) references homebase.categories (household_id, id),
  foreign key (household_id, store_id)    references homebase.stores (household_id, id)
);


-- -----------------------------------------------------------------------------------------------------
-- 2) Indizes: Sync-Download (household_id, server_updated_at) und Fremdschlüssel
-- -----------------------------------------------------------------------------------------------------
create index categories_household_sync_idx       on homebase.categories (household_id, server_updated_at);
create index categories_created_by_idx           on homebase.categories (created_by);
create index stores_household_sync_idx           on homebase.stores (household_id, server_updated_at);
create index stores_created_by_idx               on homebase.stores (created_by);
create index items_household_sync_idx            on homebase.items (household_id, server_updated_at);
create index items_created_by_idx                on homebase.items (created_by);
create index items_category_idx                  on homebase.items (household_id, category_id);
create index shopping_lists_household_sync_idx   on homebase.shopping_lists (household_id, server_updated_at);
create index shopping_lists_created_by_idx       on homebase.shopping_lists (created_by);
create index entries_household_sync_idx          on homebase.shopping_list_entries (household_id, server_updated_at);
create index entries_created_by_idx              on homebase.shopping_list_entries (created_by);
create index entries_checked_by_idx              on homebase.shopping_list_entries (checked_by);
create index entries_list_idx                    on homebase.shopping_list_entries (household_id, list_id);
create index entries_item_idx                    on homebase.shopping_list_entries (household_id, item_id);
create index entries_category_idx                on homebase.shopping_list_entries (household_id, category_id);
create index entries_store_idx                   on homebase.shopping_list_entries (household_id, store_id);


-- -----------------------------------------------------------------------------------------------------
-- 3) Sync-Trigger (Funktion aus 0001/0003): unveränderliche Spalten als Argumente.
--    household_id ist überall unveränderlich (eine Zeile wandert nie in einen anderen Haushalt),
--    bei items zusätzlich name_key (die feste ID hängt daran).
-- -----------------------------------------------------------------------------------------------------
create trigger categories_sync before insert or update on homebase.categories
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');

create trigger stores_sync before insert or update on homebase.stores
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');

create trigger items_sync before insert or update on homebase.items
  for each row execute function homebase_private.sync_before_write('household_id', 'name_key', 'created_by', 'created_at');

create trigger shopping_lists_sync before insert or update on homebase.shopping_lists
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');

create trigger shopping_list_entries_sync before insert or update on homebase.shopping_list_entries
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');


-- -----------------------------------------------------------------------------------------------------
-- 4) Tabellenrechte: nur angemeldete Nutzer, nur lesen/anlegen/ändern. KEIN delete (Löschen = deleted_at).
-- -----------------------------------------------------------------------------------------------------
revoke all on homebase.categories, homebase.stores, homebase.items, homebase.shopping_lists,
              homebase.shopping_list_entries
  from public, anon, authenticated;
grant select, insert, update on homebase.categories, homebase.stores, homebase.items, homebase.shopping_lists,
                                homebase.shopping_list_entries
  to authenticated;
grant all on homebase.categories, homebase.stores, homebase.items, homebase.shopping_lists,
             homebase.shopping_list_entries
  to service_role;


-- -----------------------------------------------------------------------------------------------------
-- 5) Row Level Security nach der Vorlage (docs/DATENBANK.md, Abschnitt 4), ohne visibility-Teil.
--    Lesen: Mitglied des Haushalts (jede Rolle). Anlegen/Ändern: Eigentümer oder Mitglied (nicht Gast).
-- -----------------------------------------------------------------------------------------------------
alter table homebase.categories            enable row level security;
alter table homebase.stores                enable row level security;
alter table homebase.items                 enable row level security;
alter table homebase.shopping_lists        enable row level security;
alter table homebase.shopping_list_entries enable row level security;

-- categories
create policy "categories: lesen" on homebase.categories for select to authenticated
  using ( (select homebase_private.is_household_member(household_id)) );
create policy "categories: anlegen" on homebase.categories for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "categories: ändern" on homebase.categories for update to authenticated
  using      ( (select homebase_private.can_write(household_id)) )
  with check ( (select homebase_private.can_write(household_id)) );

-- stores
create policy "stores: lesen" on homebase.stores for select to authenticated
  using ( (select homebase_private.is_household_member(household_id)) );
create policy "stores: anlegen" on homebase.stores for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "stores: ändern" on homebase.stores for update to authenticated
  using      ( (select homebase_private.can_write(household_id)) )
  with check ( (select homebase_private.can_write(household_id)) );

-- items
create policy "items: lesen" on homebase.items for select to authenticated
  using ( (select homebase_private.is_household_member(household_id)) );
create policy "items: anlegen" on homebase.items for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "items: ändern" on homebase.items for update to authenticated
  using      ( (select homebase_private.can_write(household_id)) )
  with check ( (select homebase_private.can_write(household_id)) );

-- shopping_lists
create policy "shopping_lists: lesen" on homebase.shopping_lists for select to authenticated
  using ( (select homebase_private.is_household_member(household_id)) );
create policy "shopping_lists: anlegen" on homebase.shopping_lists for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "shopping_lists: ändern" on homebase.shopping_lists for update to authenticated
  using      ( (select homebase_private.can_write(household_id)) )
  with check ( (select homebase_private.can_write(household_id)) );

-- shopping_list_entries
create policy "shopping_list_entries: lesen" on homebase.shopping_list_entries for select to authenticated
  using ( (select homebase_private.is_household_member(household_id)) );
create policy "shopping_list_entries: anlegen" on homebase.shopping_list_entries for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "shopping_list_entries: ändern" on homebase.shopping_list_entries for update to authenticated
  using      ( (select homebase_private.can_write(household_id)) )
  with check ( (select homebase_private.can_write(household_id)) );

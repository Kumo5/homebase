-- =====================================================================================================
-- 0009 Vorrat: Mindestbestand (Phase 4b)
-- Tabelle pantry_minimums: je Artikel höchstens ein Mindestbestand mit Menge, Einheit und Ziel-Liste.
-- Konzept: docs/DATENBANK.md Abschnitt 5 („Vorrat“).
--
-- Entscheidungen (mit dem Nutzer, 2026-12-16/17):
--   * Eigene Tabelle statt Spalten an items: Der Mindestbestand gehört zum Vorrat und soll sich nicht mit
--     Änderungen am Artikel (Favorit, Kategorie …) gegenseitig überschreiben (last write wins je Zeile).
--   * Feste ID in der App (UUID v5 aus Haushalt + Artikel): Setzen zwei Geräte offline für denselben Artikel
--     einen Mindestbestand, entsteht trotzdem nur eine Zeile. Bewusst KEIN unique (household_id, item_id):
--     Ein Verstoß würde den Upload dauerhaft blockieren; die feste ID verhindert Doppel schon.
--   * Menge ist Pflicht und größer als 0. Einheit darf leer sein (= Stück/ohne Einheit).
--     Umrechnung g↔kg und ml↔l macht die App, die Datenbank speichert nur, was eingegeben wurde.
--   * Ziel-Liste darf leer sein (= die erste Liste). Wird sie gelöscht (deleted_at), nimmt die App ebenfalls die
--     erste Liste; nichts verwaist, nichts wird umgeschrieben.
--   * Mindestbestand entfernen = deleted_at (Soft Delete wie überall).
--   * Gemeinsam im Haushalt, nichts Privates → keine Spalte "visibility" (wie Einkauf und Vorrat).
--
-- Nur eine neue Tabelle mit Indizes, Trigger, Rechten und Regeln. Bestehende Tabellen und Daten bleiben unverändert.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Tabelle. Alle Verweise (Artikel, Ziel-Liste) bleiben im SELBEN Haushalt (zusammengesetzte Fremdschlüssel).
-- -----------------------------------------------------------------------------------------------------
create table homebase.pantry_minimums (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  item_id           uuid not null,
  quantity          numeric not null check (quantity > 0 and quantity <= 100000),
  unit              text check (char_length(unit) between 1 and 20),
  target_list_id    uuid,
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  foreign key (household_id, item_id)        references homebase.items (household_id, id),
  foreign key (household_id, target_list_id) references homebase.shopping_lists (household_id, id)
);


-- -----------------------------------------------------------------------------------------------------
-- 2) Indizes: Sync-Download (household_id, server_updated_at) und Fremdschlüssel
-- -----------------------------------------------------------------------------------------------------
create index pantry_minimums_household_sync_idx on homebase.pantry_minimums (household_id, server_updated_at);
create index pantry_minimums_created_by_idx     on homebase.pantry_minimums (created_by);
create index pantry_minimums_item_idx           on homebase.pantry_minimums (household_id, item_id);
create index pantry_minimums_target_list_idx    on homebase.pantry_minimums (household_id, target_list_id);


-- -----------------------------------------------------------------------------------------------------
-- 3) Sync-Trigger (Funktion aus 0001/0003): household_id, created_by, created_at unveränderlich
-- -----------------------------------------------------------------------------------------------------
create trigger pantry_minimums_sync before insert or update on homebase.pantry_minimums
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');


-- -----------------------------------------------------------------------------------------------------
-- 4) Tabellenrechte: nur angemeldete Nutzer, nur lesen/anlegen/ändern. KEIN delete (Entfernen = deleted_at).
-- -----------------------------------------------------------------------------------------------------
revoke all on homebase.pantry_minimums from public, anon, authenticated;
grant select, insert, update on homebase.pantry_minimums to authenticated;
grant all on homebase.pantry_minimums to service_role;


-- -----------------------------------------------------------------------------------------------------
-- 5) Row Level Security nach der Vorlage (docs/DATENBANK.md, Abschnitt 4), ohne visibility-Teil.
--    Lesen: Mitglied des Haushalts (jede Rolle). Anlegen/Ändern: Eigentümer oder Mitglied (nicht Gast).
-- -----------------------------------------------------------------------------------------------------
alter table homebase.pantry_minimums enable row level security;

create policy "pantry_minimums: lesen" on homebase.pantry_minimums for select to authenticated
  using ( (select homebase_private.is_household_member(household_id)) );
create policy "pantry_minimums: anlegen" on homebase.pantry_minimums for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "pantry_minimums: ändern" on homebase.pantry_minimums for update to authenticated
  using      ( (select homebase_private.can_write(household_id)) )
  with check ( (select homebase_private.can_write(household_id)) );

-- =====================================================================================================
-- 0006 Einkauf: Prioritäten und gemerktes Geschäft (Phase 3c)
-- Konzept: docs/VISION.md Abschnitt 4a, docs/DATENBANK.md Abschnitt 5.
--
-- Entscheidungen (mit dem Nutzer, 2026-12-14):
--   * Die Priorität hängt am EINTRAG (Dringlichkeit hängt von der Situation ab, nicht vom Produkt).
--   * Eigene Prioritäten (anlegen, umbenennen, löschen) mit drei Vorlagen „Dringend“, „Normal“, „Optional“.
--     Die Vorlagen bekommen in der App feste IDs (UUID v5 aus Haushalt + Schlüssel) wie die Kategorien,
--     damit zwei Geräte sie nicht doppelt anlegen. „Normal“ ist fest (Regel in der App, wie „Sonstiges“).
--   * priority_id leer = „Normal“. So funktionieren ältere App-Versionen ohne die neue Spalte weiter.
--     Zeigt ein Eintrag auf eine gelöschte Priorität, gilt er ebenfalls als „Normal“ (nichts verwaist).
--   * Ein Artikel merkt sich sein Geschäft (default_store_id), so wie heute die Kategorie.
--   * Gemeinsam im Haushalt, nichts Privates → keine Spalte "visibility".
--
-- Nur eine neue Tabelle und zwei neue, leere Spalten. Bestehende Daten bleiben unverändert.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Neue Tabelle: Prioritäten
--    color: nur ein Name aus einer festen Liste. Welche Design-Farbe dazu gehört, entscheidet die App
--    (keine festen Farbwerte in der Datenbank).
-- -----------------------------------------------------------------------------------------------------
create table homebase.shopping_priorities (
  id                uuid primary key,
  household_id      uuid not null references homebase.households (id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 30),
  sort_order        integer not null default 0,
  color             text not null default 'grau'
                      check (color in ('rot', 'orange', 'gelb', 'gruen', 'blau', 'lila', 'grau')),
  icon              text check (char_length(icon) <= 40),
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  unique (household_id, id)
);


-- -----------------------------------------------------------------------------------------------------
-- 2) Neue Spalten (beide leer erlaubt; Verweise nur in den EIGENEN Haushalt, zusammengesetzte Fremdschlüssel)
-- -----------------------------------------------------------------------------------------------------
alter table homebase.shopping_list_entries
  add column priority_id uuid,
  add constraint entries_priority_fk foreign key (household_id, priority_id)
    references homebase.shopping_priorities (household_id, id);

alter table homebase.items
  add column default_store_id uuid,
  add constraint items_default_store_fk foreign key (household_id, default_store_id)
    references homebase.stores (household_id, id);


-- -----------------------------------------------------------------------------------------------------
-- 3) Indizes: Sync-Download und Fremdschlüssel
-- -----------------------------------------------------------------------------------------------------
create index shopping_priorities_household_sync_idx on homebase.shopping_priorities (household_id, server_updated_at);
create index shopping_priorities_created_by_idx     on homebase.shopping_priorities (created_by);
create index entries_priority_idx                   on homebase.shopping_list_entries (household_id, priority_id);
create index items_default_store_idx                on homebase.items (household_id, default_store_id);


-- -----------------------------------------------------------------------------------------------------
-- 4) Sync-Trigger (Funktion aus 0001/0003): household_id, created_by, created_at unveränderlich
-- -----------------------------------------------------------------------------------------------------
create trigger shopping_priorities_sync before insert or update on homebase.shopping_priorities
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');


-- -----------------------------------------------------------------------------------------------------
-- 5) Tabellenrechte: nur angemeldete Nutzer, nur lesen/anlegen/ändern. KEIN delete (Löschen = deleted_at).
-- -----------------------------------------------------------------------------------------------------
revoke all on homebase.shopping_priorities from public, anon, authenticated;
grant select, insert, update on homebase.shopping_priorities to authenticated;
grant all on homebase.shopping_priorities to service_role;


-- -----------------------------------------------------------------------------------------------------
-- 6) Row Level Security nach der Vorlage (docs/DATENBANK.md, Abschnitt 4), ohne visibility-Teil.
--    Lesen: Mitglied des Haushalts. Anlegen/Ändern: Eigentümer oder Mitglied (nicht Gast).
-- -----------------------------------------------------------------------------------------------------
alter table homebase.shopping_priorities enable row level security;

create policy "shopping_priorities: lesen" on homebase.shopping_priorities for select to authenticated
  using ( (select homebase_private.is_household_member(household_id)) );
create policy "shopping_priorities: anlegen" on homebase.shopping_priorities for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "shopping_priorities: ändern" on homebase.shopping_priorities for update to authenticated
  using      ( (select homebase_private.can_write(household_id)) )
  with check ( (select homebase_private.can_write(household_id)) );

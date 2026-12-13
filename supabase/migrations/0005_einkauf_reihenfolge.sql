-- =====================================================================================================
-- 0005_einkauf_reihenfolge: Phase 3b – Reihenfolge der Artikel und Umbenennen per Umzug
--
-- 1) items.sort_order: Platz eines Artikels in seiner Kategorie, gilt für alle Listen des Haushalts
--    (entschieden 2026-12-13). null = noch nie verschoben → nach den sortierten, alphabetisch.
--    (Kategorien haben sort_order schon seit 0004.)
--
-- 2) Umbenennen: Die ID eines bekannten Artikels hängt an seinem Namen (name_key). Eine echte
--    Namensänderung („Toilettenpaier“ → „Toilettenpapier“) legt deshalb den Artikel mit neuem Namen an,
--    zieht die Einträge um und markiert den alten als „zusammengeführt“:
--      merged_into = neuer Artikel, merged_at = Zeitpunkt, deleted_at gesetzt.
--    Ein Gerät, das offline war, kennt das noch nicht und lädt evtl. den alten Artikel wieder „lebendig“
--    hoch (z. B. weil dort jemand „Toilettenpaier“ eingetippt hat). Ohne Schutz würde der alte Artikel
--    zurückkehren und es gäbe beide. Der neue Trigger verhindert das:
--      - Kennt die hochgeladene Fassung den letzten Umzug nicht (merged_at anders als auf dem Server),
--        bleiben merged_into, merged_at und deleted_at so, wie sie auf dem Server sind.
--      - Wer den Umzug kennt (gleiches merged_at), darf den alten Artikel bewusst wiederbeleben
--        (merged_into = null), z. B. wenn jemand später wieder genau „Milch“ statt „Hafermilch“ will.
--      - Grundregel: Ein zusammengeführter Artikel ist immer gelöscht.
--    Die Einträge des Offline-Geräts zieht die App danach selbst auf den neuen Artikel um (nichts geht
--    verloren, keine doppelten Einträge).
--
-- Keine neue Tabelle, keine Daten werden verändert. RLS und Rechte der Tabelle items bleiben gleich.
-- =====================================================================================================

-- 1) Neue Spalten
alter table homebase.items
  add column sort_order  integer,
  add column merged_into uuid,
  add column merged_at   timestamptz;

-- Verweis nur auf einen Artikel im selben Haushalt; geprüft erst am Ende der Übertragung
-- (der neue Artikel und der alte können im selben Upload kommen)
alter table homebase.items
  add constraint items_merged_into_fk foreign key (household_id, merged_into)
    references homebase.items (household_id, id) deferrable initially deferred,
  add constraint items_merged_nicht_selbst check (merged_into is null or merged_into <> id),
  add constraint items_merged_ist_geloescht check (merged_into is null or deleted_at is not null),
  add constraint items_merged_mit_zeit check (merged_into is null or merged_at is not null);

-- Index für den Fremdschlüssel (vom Performance-Advisor verlangt)
create index items_merged_into_idx on homebase.items (household_id, merged_into);

-- 2) Schutz vor veralteten Fassungen eines zusammengeführten Artikels.
--    Läuft nach items_sync (Trigger feuern alphabetisch; items_sync verwirft ältere Fassungen vorher).
create function homebase_private.items_merge_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.merged_into is not null and new.merged_at is distinct from old.merged_at then
    -- Fassung von einem Gerät, das den letzten Umzug nicht kennt: Umzug bleibt bestehen
    new.merged_into := old.merged_into;
    new.merged_at   := old.merged_at;
    new.deleted_at  := old.deleted_at;
  end if;
  if new.merged_into is not null and new.deleted_at is null then
    -- auch ältere App-Versionen (kennen die Spalten nicht) können ihn so nicht wiederbeleben
    new.deleted_at := coalesce(old.deleted_at, new.updated_at);
  end if;
  return new;
end;
$$;

revoke execute on function homebase_private.items_merge_guard() from public, anon, authenticated;

create trigger items_zusammenfuehren before update on homebase.items
  for each row execute function homebase_private.items_merge_guard();

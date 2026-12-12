-- =====================================================================================================
-- 0001 Grundlagen (Phase 1b)
-- Advisor-Warnung beheben, Schemas anlegen, gemeinsame Typen und den Sync-Trigger bereitstellen.
-- Konzept: docs/DATENBANK.md (Abschnitte 1, 2 und 4)
-- =====================================================================================================

-- 1) Advisor-Warnung aus Phase 0 (vom Nutzer freigegeben):
--    Die Hilfsfunktion des Projekts für automatisches RLS war über die API für jeden aufrufbar.
--    Der Event-Trigger, der sie benutzt, läuft unabhängig davon weiter.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;


-- 2) Schemas
--    homebase          = Tabellen der App, wird über die Data API freigegeben (nur für angemeldete Nutzer)
--    homebase_private  = Hilfsfunktionen, wird NICHT über die API freigegeben
create schema if not exists homebase;
create schema if not exists homebase_private;

revoke all on schema homebase from public, anon;
grant usage on schema homebase to authenticated, service_role;

-- Die Rechte-Funktionen werden in RLS-Regeln aufgerufen. Dafür braucht die Rolle "authenticated"
-- Zugriff auf das Schema. Über die API erreichbar ist es trotzdem nicht (nicht freigegeben).
revoke all on schema homebase_private from public, anon;
grant usage on schema homebase_private to authenticated, service_role;

-- Postgres erlaubt neue Funktionen standardmäßig JEDEM. In beiden Schemas abschalten,
-- Rechte werden je Funktion ausdrücklich vergeben.
alter default privileges in schema homebase revoke execute on functions from public;
alter default privileges in schema homebase_private revoke execute on functions from public;


-- 3) Rollen im Haushalt: Eigentümer, Mitglied, Gast (nur lesen)
create type homebase.household_role as enum ('owner', 'member', 'guest');


-- 4) Gemeinsamer Sync-Trigger für alle synchronisierten Tabellen
--    a) "last write wins": Ist das eingehende updated_at ÄLTER als das gespeicherte, wird die Änderung
--       verworfen (return null). Die Zeile fehlt dann in der Rückgabe des Upserts, daran erkennt das
--       Gerät den verlorenen Konflikt (docs/SYNC.md). Gleich alt = gleiche Fassung, wird angenommen.
--    b) Unveränderliche Spalten (als Trigger-Argumente übergeben, z. B. household_id, created_by,
--       created_at) behalten bei Änderungen immer ihren alten Wert. Ausnahme: Server-Rechte
--       (service_role), nötig für "Konto löschen" in Phase 7.
--    c) server_updated_at setzt immer der Server. Grundlage für "Änderungen seit dem letzten Sync".
create function homebase_private.sync_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  keep jsonb := '{}'::jsonb;
  col text;
begin
  if tg_op = 'UPDATE' then
    if new.updated_at < old.updated_at then
      return null;
    end if;

    if coalesce((select auth.role()), '') <> 'service_role' then
      foreach col in array tg_argv loop
        keep := keep || jsonb_build_object(col, to_jsonb(old) -> col);
      end loop;
      new := jsonb_populate_record(new, keep);
    end if;
  end if;

  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

revoke execute on function homebase_private.sync_before_write() from public, anon, authenticated;

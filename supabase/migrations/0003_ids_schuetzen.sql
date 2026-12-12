-- =====================================================================================================
-- 0003_ids_schuetzen: feste IDs gegen „vorab belegen“ absichern (Befund der Prüfung von Phase 1b)
--
-- Problem: Die festen IDs (UUID v5) von Haushalt und Eigentümer-Mitgliedschaft lassen sich aus der
-- Nutzer-ID berechnen. Bisher konnte ein angemeldeter Nutzer
--   a) die id seines eigenen Haushalts per UPDATE auf die feste ID eines anderen Nutzers ändern und
--   b) seine Mitgliedschaft gleich mit der festen Mitgliedschafts-ID eines anderen Nutzers anlegen.
-- Der andere Nutzer könnte dann seinen eigenen Haushalt nie hochladen (Sync bliebe hängen).
-- Kein Datenleck, aber eine Störung. Dafür braucht man ein Konto im Projekt (Registrierung ist gesperrt).
--
-- Lösung:
--   1) Der gemeinsame Sync-Trigger hält die Spalte id bei jeder Änderung fest (für alle Sync-Tabellen,
--      auch die künftigen der Module). Eine id ändert sich in HOMEBASE nie.
--   2) Neue Funktion personal_membership_id() und Anlege-Regel: die eigene Eigentümer-Mitgliedschaft
--      muss ihre feste ID haben (wie beim Haushalt).
-- Keine Tabellen werden angelegt oder gelöscht, keine Daten verändert.
-- =====================================================================================================

-- 1) Trigger: id ist unveränderlich (auch für service_role, eine geänderte id bräuchte niemand)
create or replace function homebase_private.sync_before_write()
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

    new.id := old.id;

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

-- 2) Feste ID der eigenen Eigentümer-Mitgliedschaft (gleich wie personalMembershipId in
--    src/shared/household/ids.ts)
create function homebase_private.personal_membership_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989'::uuid, (select auth.uid())::text || ':personal:owner');
$$;

revoke execute on function homebase_private.personal_membership_id() from public, anon;
grant execute on function homebase_private.personal_membership_id() to authenticated, service_role;

drop policy "household_members: anlegen" on homebase.household_members;

-- Anlegen: nur sich selbst, nur als Eigentümer, nur im selbst angelegten Haushalt, nur mit der festen ID.
-- Weitere Mitglieder kommen erst in Phase 7 über Einladungen dazu (dann wird diese Regel erweitert).
create policy "household_members: anlegen" on homebase.household_members for insert to authenticated
  with check (
    id = (select homebase_private.personal_membership_id())
    and user_id = (select auth.uid())
    and created_by = (select auth.uid())
    and role = 'owner'
    and (select homebase_private.is_household_creator(household_id))
  );

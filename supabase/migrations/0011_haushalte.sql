-- =====================================================================================================
-- 0011_haushalte (Phase 7a): mehrere Haushalte je Konto
--
-- Bisher durfte jedes Konto nur seinen persönlichen Haushalt (feste ID) anlegen. Neu:
--   1) Weitere Haushalte („Familie“, „Ich & Partnerin“) entstehen nur über die geprüfte Funktion
--      homebase.create_household(). Sie legt Haushalt und Eigentümer-Mitgliedschaft in EINEM Schritt an.
--      Die ID kommt aus dem Browser (wiederholbar ohne Doppelte), muss aber eine zufällige UUID v4 sein:
--      Die festen IDs der persönlichen Haushalte sind v5 und können so nie vorab belegt werden.
--      Höchstens 20 zusätzliche Haushalte je Konto (gegen versehentliches oder böswilliges Fluten).
--   2) Umbenennen weiterer Haushalte nur über homebase.rename_household() (nur Eigentümer).
--      Den persönlichen Haushalt benennt die App weiter über die Sync-Engine um (auch offline).
--   3) Löschen nur über homebase.delete_household(): nur Eigentümer, nie der persönliche Haushalt.
--      Haushalt und alle Mitgliedschaften bekommen deleted_at (Soft Delete, per SQL wiederherstellbar).
--      Die Inhalte (Listen, Vorrat, Fotos) bleiben auf dem Server, sind aber für niemanden mehr sichtbar.
--   4) Schließt Lücken aus 0002:
--      - Mitgliedschaften lassen sich nicht mehr direkt ändern (bisher konnte ein Eigentümer z. B. sich
--        selbst herabstufen; dann hätte der Haushalt keinen Eigentümer). Erlaubt bleibt nur das erneute
--        Hochladen der eigenen persönlichen Eigentümer-Mitgliedschaft (Erststart auf einem zweiten Gerät).
--        Rollen ändern, entfernen und austreten kommen in 0012 als geprüfte Funktionen.
--      - Haushalt direkt ändern nur noch beim eigenen persönlichen Haushalt und nur als Eigentümer; dabei
--        nie deleted_at setzen. Weitere Haushalte ändern sich nur über die Funktionen.
--   Die App schickt Haushalte und Mitgliedschaften außer den persönlichen nie über den normalen Upload
--   (src/shared/household/tables.ts, `uploadable`), damit nichts dauerhaft in der Warteschlange hängt.
--      - Haushalt lesen: Mitglieder; der Ersteller ohne Mitgliedschaft nur beim persönlichen Haushalt
--        (nötig für das allererste Hochladen).
--
-- Muster: Die Arbeit machen security-definer-Funktionen in homebase_private (nicht über die API
-- erreichbar). In homebase liegen nur dünne Aufrufer (security invoker), die die App per RPC aufruft.
-- Fehler kommen als kurze Schlüssel (z. B. 'not_owner'); die App übersetzt sie (src/shared/i18n/de.ts).
--
-- Unberührt: alle Inhalts-Tabellen (Einkauf, Vorrat, Katalog), profiles-Regeln, Storage-Regeln, Daten.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Hilfsfunktion: Ist das der persönliche Haushalt seines Erstellers?
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.is_personal_household(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from homebase.households h
    where h.id = hid
      and h.id = extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989'::uuid, h.created_by::text || ':personal')
  );
$$;


-- -----------------------------------------------------------------------------------------------------
-- 2) Haushalt anlegen
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.create_household(p_id uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid   uuid := (select auth.uid());
  clean text := btrim(coalesce(p_name, ''));
  owner uuid;
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if p_id is null or substr(p_id::text, 15, 1) <> '4' then
    raise exception 'invalid_id' using errcode = '22023';
  end if;
  if char_length(clean) not between 1 and 100 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;

  -- Wiederholter Aufruf (z. B. Antwort ging unterwegs verloren): gleiches Ergebnis, nichts doppelt.
  select h.created_by into owner from homebase.households h where h.id = p_id;
  if found then
    if owner = uid and exists (
      select 1 from homebase.household_members m
      where m.household_id = p_id and m.user_id = uid and m.deleted_at is null
    ) then
      return p_id;
    end if;
    raise exception 'id_taken' using errcode = '42501';
  end if;

  if (select count(*) from homebase.households h
      where h.created_by = uid and h.deleted_at is null
        and not homebase_private.is_personal_household(h.id)) >= 20 then
    raise exception 'too_many_households' using errcode = '54000';
  end if;

  insert into homebase.households (id, name, created_by, updated_at)
    values (p_id, clean, uid, now());
  insert into homebase.household_members (id, household_id, user_id, role, created_by, updated_at)
    values (gen_random_uuid(), p_id, uid, 'owner', uid, now());
  return p_id;
end;
$$;


-- -----------------------------------------------------------------------------------------------------
-- 3a) Haushalt umbenennen (weitere Haushalte; der persönliche geht weiter über die Sync-Engine)
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.rename_household(p_id uuid, p_name text)
returns void
language plpgsql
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
  if not homebase_private.is_household_owner(p_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if char_length(clean) not between 1 and 100 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  update homebase.households
     set name = clean, updated_at = greatest(now(), updated_at + interval '1 millisecond')
   where id = p_id and deleted_at is null;
end;
$$;


-- -----------------------------------------------------------------------------------------------------
-- 3b) Haushalt löschen (Soft Delete samt aller Mitgliedschaften)
-- -----------------------------------------------------------------------------------------------------
create function homebase_private.delete_household(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if not homebase_private.is_household_owner(p_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if homebase_private.is_personal_household(p_id) then
    raise exception 'personal_household' using errcode = '42501';
  end if;

  -- updated_at nie kleiner als vorher, sonst würde der Sync-Trigger die Änderung verwerfen
  update homebase.households
     set deleted_at = now(), updated_at = greatest(now(), updated_at + interval '1 millisecond')
   where id = p_id and deleted_at is null;
  update homebase.household_members
     set deleted_at = now(), updated_at = greatest(now(), updated_at + interval '1 millisecond')
   where household_id = p_id and deleted_at is null;
  -- Wer ihn als Standard-Haushalt hatte, startet wieder im persönlichen Haushalt
  update homebase.profiles
     set default_household_id = null, updated_at = greatest(now(), updated_at + interval '1 millisecond')
   where default_household_id = p_id;
end;
$$;

revoke execute on function
  homebase_private.is_personal_household(uuid),
  homebase_private.create_household(uuid, text),
  homebase_private.rename_household(uuid, text),
  homebase_private.delete_household(uuid)
from public, anon;
grant execute on function
  homebase_private.is_personal_household(uuid),
  homebase_private.create_household(uuid, text),
  homebase_private.rename_household(uuid, text),
  homebase_private.delete_household(uuid)
to authenticated, service_role;


-- -----------------------------------------------------------------------------------------------------
-- 4) Aufrufer für die App (RPC). security invoker: die Prüfungen stecken in den Funktionen oben.
-- -----------------------------------------------------------------------------------------------------
create function homebase.create_household(p_id uuid, p_name text)
returns uuid
language sql
security invoker
set search_path = ''
as $$ select homebase_private.create_household(p_id, p_name); $$;

create function homebase.rename_household(p_id uuid, p_name text)
returns void
language sql
security invoker
set search_path = ''
as $$ select homebase_private.rename_household(p_id, p_name); $$;

create function homebase.delete_household(p_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$ select homebase_private.delete_household(p_id); $$;

revoke execute on function homebase.create_household(uuid, text), homebase.rename_household(uuid, text),
  homebase.delete_household(uuid) from public, anon;
grant execute on function homebase.create_household(uuid, text), homebase.rename_household(uuid, text),
  homebase.delete_household(uuid) to authenticated, service_role;


-- -----------------------------------------------------------------------------------------------------
-- 5) Regeln (RLS) anpassen
-- -----------------------------------------------------------------------------------------------------

-- households: lesen. Mitglieder; ohne Mitgliedschaft nur der eigene persönliche Haushalt
-- (Erststart: Haushalt ist schon hochgeladen, die Mitgliedschaft noch nicht).
drop policy "households: lesen" on homebase.households;
create policy "households: lesen" on homebase.households for select to authenticated
  using (
    (select homebase_private.is_household_member(id))
    or (created_by = (select auth.uid()) and id = (select homebase_private.personal_household_id()))
  );

-- households: ändern (Sync-Engine). Nur der eigene persönliche Haushalt als Eigentümer, nie löschen.
-- Weitere Haushalte: nur über rename_household / delete_household.
drop policy "households: ändern" on homebase.households;
create policy "households: ändern" on homebase.households for update to authenticated
  using (
    id = (select homebase_private.personal_household_id())
    and (select homebase_private.is_household_owner(id))
  )
  with check (
    id = (select homebase_private.personal_household_id())
    and (select homebase_private.is_household_owner(id))
    and deleted_at is null
  );

-- household_members: ändern. Nur noch das erneute Hochladen der eigenen persönlichen
-- Eigentümer-Mitgliedschaft (Upsert vom zweiten Gerät). household_id und user_id hält der Sync-Trigger fest.
drop policy "household_members: ändern" on homebase.household_members;
create policy "household_members: ändern" on homebase.household_members for update to authenticated
  using (
    id = (select homebase_private.personal_membership_id())
    and user_id = (select auth.uid())
  )
  with check (
    id = (select homebase_private.personal_membership_id())
    and user_id = (select auth.uid())
    and role = 'owner'
    and deleted_at is null
  );

-- households: anlegen und household_members: anlegen bleiben unverändert (nur der persönliche Haushalt
-- mit fester ID). Alle weiteren Haushalte und Mitgliedschaften entstehen nur über die Funktionen.

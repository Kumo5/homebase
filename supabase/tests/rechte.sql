-- =====================================================================================================
-- Rechte-Tests für das Fundament (Phase 1b, erweitert um 0003)
-- Spielt zwei Testnutzer A und B durch. Alles läuft in EINER Transaktion und wird am Ende mit
-- "rollback" zurückgenommen: Es bleibt nichts in der Datenbank zurück, auch keine Testnutzer.
-- Schlägt eine Prüfung fehl, bricht das Skript mit "FEHLER: …" ab (und nimmt ebenfalls alles zurück).
-- Ausführen: im Supabase SQL Editor oder über das Supabase-Werkzeug von Claude.
-- =====================================================================================================
begin;

-- Testnutzer (die Adressen enden auf .invalid und können nie echte Postfächer sein)
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
   'test-a@homebase.invalid', '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-0000-4000-8000-000000000002', 'authenticated', 'authenticated',
   'test-b@homebase.invalid', '{}', '{}', now(), now());

-- Hilfsfunktion nur für diesen Test (verschwindet mit dem rollback): als Nutzer X auftreten
create function pg_temp.als(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function pg_temp.pruefe(bedingung boolean, text text) returns void language plpgsql as $$
begin
  if not coalesce(bedingung, false) then
    raise exception 'FEHLER: %', text;
  end if;
end $$;

grant execute on function pg_temp.als(uuid), pg_temp.pruefe(boolean, text) to authenticated, anon;

do $$
declare
  a  uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
  b  uuid := 'bbbbbbbb-0000-4000-8000-000000000002';
  ha uuid;  -- persönlicher Haushalt von A
  hb uuid;  -- persönlicher Haushalt von B
  hc uuid;  -- feste Haushalts-ID eines dritten (nicht vorhandenen) Nutzers C
  n  int;
  t1 timestamptz;
begin
  -- ---------------------------------------------------------------- A richtet sich ein (Erststart)
  perform pg_temp.als(a);
  ha := homebase_private.personal_household_id();

  insert into homebase.households (id, name, updated_at) values (ha, 'Haushalt A', '2000-01-01');
  insert into homebase.household_members (id, household_id, user_id, role, updated_at)
    values (homebase_private.personal_membership_id(), ha, a, 'owner', '2000-01-01');
  insert into homebase.profiles (id, display_name, default_household_id, updated_at)
    values (a, 'A', ha, '2000-01-01');

  perform pg_temp.pruefe((select created_by from homebase.households where id = ha) = a,
    '1 created_by wird vom Server gesetzt');
  perform pg_temp.pruefe(homebase_private.can_write(ha), '2 A darf im eigenen Haushalt schreiben');

  -- ---------------------------------------------------------------- A: eigenen Haushalt nicht mit fremder ID
  begin
    insert into homebase.households (id, name) values (gen_random_uuid(), 'zweiter Haushalt');
    raise exception 'FEHLER: 3 Haushalt mit beliebiger ID darf nicht angelegt werden';
  exception when insufficient_privilege then null;
  end;

  -- ---------------------------------------------------------------- last write wins
  update homebase.households set name = 'ALT', updated_at = '1999-01-01' where id = ha;
  perform pg_temp.pruefe((select name from homebase.households where id = ha) = 'Haushalt A',
    '4 ältere Änderung wird verworfen');

  select server_updated_at into t1 from homebase.households where id = ha;
  update homebase.households set name = 'NEU', updated_at = '2001-01-01', created_by = b,
    created_at = '1990-01-01' where id = ha;
  perform pg_temp.pruefe((select name from homebase.households where id = ha) = 'NEU',
    '5 neuere Änderung wird übernommen');
  perform pg_temp.pruefe((select created_by from homebase.households where id = ha) = a,
    '6 created_by lässt sich nicht ändern');
  perform pg_temp.pruefe((select created_at from homebase.households where id = ha) <> '1990-01-01',
    '7 created_at lässt sich nicht ändern');
  perform pg_temp.pruefe((select server_updated_at from homebase.households where id = ha) > t1,
    '8 server_updated_at wird vom Server weitergesetzt');

  -- ---------------------------------------------------------------- Löschen ist verboten (nur Soft Delete)
  begin
    delete from homebase.households where id = ha;
    raise exception 'FEHLER: 9 echtes Löschen muss verboten sein';
  exception when insufficient_privilege then null;
  end;

  -- ---------------------------------------------------------------- B: sieht nichts von A
  perform pg_temp.als(b);
  hb := homebase_private.personal_household_id();
  perform pg_temp.pruefe(hb <> ha, '10 jeder Nutzer hat eine eigene feste Haushalts-ID');

  perform pg_temp.pruefe(not exists (select 1 from homebase.households where id = ha), '11 B sieht A''s Haushalt nicht');
  perform pg_temp.pruefe(not exists (select 1 from homebase.household_members where household_id = ha),
    '12 B sieht A''s Mitglieder nicht');
  perform pg_temp.pruefe(not exists (select 1 from homebase.profiles where id = a), '13 B sieht A''s Profil nicht');

  -- B kann A's Haushalt nicht ändern (betrifft 0 Zeilen)
  update homebase.households set name = 'gekapert', updated_at = '2100-01-01' where id = ha;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '14 B kann A''s Haushalt nicht ändern');

  -- B kann sich nicht in A's Haushalt eintragen
  begin
    insert into homebase.household_members (id, household_id, user_id, role) values (gen_random_uuid(), ha, b, 'owner');
    raise exception 'FEHLER: 15 B darf sich nicht in A''s Haushalt eintragen';
  exception when insufficient_privilege then null;
  end;

  -- B kann die ID eines fremden Haushalts nicht vorab belegen (hier: A's ID, als wäre sie noch frei)
  begin
    insert into homebase.households (id, name) values (ha, 'vorab belegt');
    raise exception 'FEHLER: 16 B darf keine fremde Haushalts-ID belegen';
  exception when insufficient_privilege or unique_violation then null;
  end;

  -- B kann kein Profil für A anlegen
  begin
    insert into homebase.profiles (id, display_name) values (a, 'falsch');
    raise exception 'FEHLER: 17 B darf kein fremdes Profil anlegen';
  exception when insufficient_privilege or unique_violation then null;
  end;

  -- B richtet seinen eigenen Haushalt ein; A's Daten bleiben unsichtbar
  insert into homebase.households (id, name) values (hb, 'Haushalt B');
  insert into homebase.household_members (id, household_id, user_id, role)
    values (homebase_private.personal_membership_id(), hb, b, 'owner');
  perform pg_temp.pruefe((select count(*) from homebase.households) = 1, '18 B sieht genau einen Haushalt (seinen)');

  -- ---------------------------------------------------------------- A: niemanden sonst eintragen, nicht als Gast/Mitglied
  perform pg_temp.als(a);
  begin
    insert into homebase.household_members (id, household_id, user_id, role) values (gen_random_uuid(), ha, b, 'member');
    raise exception 'FEHLER: 19 A darf (vor Phase 7) niemand anderen eintragen';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.pruefe(not exists (select 1 from homebase.households where id = hb), '20 A sieht B''s Haushalt nicht');

  -- ---------------------------------------------------------------- feste IDs lassen sich nicht umbiegen (0003)
  hc := extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989'::uuid, 'cccccccc-0000-4000-8000-000000000003:personal');
  update homebase.households set id = hc, updated_at = '2002-01-01' where id = ha;
  perform pg_temp.pruefe(exists (select 1 from homebase.households where id = ha)
    and not exists (select 1 from homebase.households where id = hc), '23 die id eines Haushalts lässt sich nicht ändern');

  begin
    insert into homebase.household_members (id, household_id, user_id, role)
      values (extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989'::uuid, 'cccccccc-0000-4000-8000-000000000003:personal:owner'),
              ha, a, 'owner');
    raise exception 'FEHLER: 24 Mitgliedschaft mit fremder fester ID muss abgelehnt werden';
  exception when insufficient_privilege then null;
  end;

  -- ---------------------------------------------------------------- so lädt die App hoch: Upsert mit Rückgabe
  with r as (
    insert into homebase.households (id, name, updated_at) values (ha, 'Upsert', '2003-01-01')
    on conflict (id) do update set name = excluded.name, updated_at = excluded.updated_at
    returning id, updated_at
  ) select count(*) into n from r;
  perform pg_temp.pruefe(n = 1 and (select name from homebase.households where id = ha) = 'Upsert',
    '25 Upsert des eigenen Haushalts klappt und gibt die Zeile zurück');

  with r as (
    insert into homebase.households (id, name, updated_at) values (ha, 'zu alt', '1998-01-01')
    on conflict (id) do update set name = excluded.name, updated_at = excluded.updated_at
    returning id, updated_at
  ) select count(*) into n from r;
  perform pg_temp.pruefe(n = 0 and (select name from homebase.households where id = ha) = 'Upsert',
    '26 älterer Upsert wird verworfen und fehlt in der Rückgabe (= Konflikt verloren)');

  with r as (
    insert into homebase.household_members (id, household_id, user_id, role, updated_at)
      values (homebase_private.personal_membership_id(), ha, a, 'owner', '2003-01-01')
    on conflict (id) do update set household_id = excluded.household_id, user_id = excluded.user_id,
      role = excluded.role, updated_at = excluded.updated_at
    returning id, updated_at
  ) select count(*) into n from r;
  perform pg_temp.pruefe(n = 1, '27 Upsert der eigenen Mitgliedschaft klappt');

  with r as (
    insert into homebase.profiles (id, display_name, default_household_id, updated_at)
      values (a, 'A neu', ha, '2003-01-01')
    on conflict (id) do update set display_name = excluded.display_name,
      default_household_id = excluded.default_household_id, updated_at = excluded.updated_at
    returning id, updated_at
  ) select count(*) into n from r;
  perform pg_temp.pruefe(n = 1, '28 Upsert des eigenen Profils klappt');

  -- ---------------------------------------------------------------- nicht angemeldet (anon): kein Zugriff
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
  begin
    perform 1 from homebase.households;
    raise exception 'FEHLER: 21 Nicht angemeldete Besucher dürfen nichts lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform homebase_private.is_household_member(ha);
    raise exception 'FEHLER: 22 Nicht angemeldete Besucher dürfen die Rechte-Funktionen nicht aufrufen';
  exception when insufficient_privilege then null;
  end;

  raise notice 'Alle 28 Rechte-Tests bestanden.';
end $$;

select 'Alle 28 Rechte-Tests bestanden' as ergebnis;

rollback;

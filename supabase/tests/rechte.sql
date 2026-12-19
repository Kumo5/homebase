-- =====================================================================================================
-- Rechte-Tests für Fundament, Einkauf und Vorrat (Phase 1b, erweitert um 0003 bis 0011)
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
  ns uuid := 'ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989';  -- Namensraum der festen IDs
  ka uuid;  -- Kategorie von A
  sa uuid;  -- Geschäft von A
  ia uuid;  -- bekannter Artikel "Milch" von A
  la uuid;  -- Einkaufsliste von A
  ea uuid;  -- Eintrag auf A's Liste
  kb uuid;  -- Kategorie von B
  ib uuid;  -- bekannter Artikel von B
  im uuid;  -- Artikel "Hafermilch" von A (Ziel eines Umzugs, 0005)
  pa uuid;  -- Priorität von A (0006)
  pb uuid;  -- Priorität von B (0006)
  sb uuid;  -- Geschäft von B (0006)
  fa text;  -- Bildpfad von A (0007)
  fb text;  -- Bildpfad von B (0007)
  oa uuid;  -- Lagerort von A (0008)
  ob uuid;  -- Lagerort von B (0008)
  va uuid;  -- Vorratsposten von A (0008)
  vb uuid;  -- Vorratsposten von B (0008)
  ma uuid;  -- Mindestbestand von A (0009)
  mb uuid;  -- Mindestbestand von B (0009)
  lb uuid;  -- Einkaufsliste von B (0009)
  n  int;
  t1 timestamptz;
  hx uuid;  -- weiterer Haushalt von A (0011)
  hy uuid;  -- weiterer Haushalt von B (0011)
  lx uuid;  -- Liste in A's weiterem Haushalt (0011)
  msg text; -- Fehlerschlüssel einer Funktion (0011)
  i  int;
begin
  -- ---------------------------------------------------------------- Bucket (0007), noch mit Admin-Rechten geprüft
  perform pg_temp.pruefe((select not public and file_size_limit = 2097152
      and allowed_mime_types @> array['image/webp', 'image/jpeg', 'image/png']
      and cardinality(allowed_mime_types) = 3
      from storage.buckets where id = 'homebase-files'),
    '73 Bucket homebase-files ist privat, höchstens 2 MB, nur WebP/JPEG/PNG');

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

  -- ---------------------------------------------------------------- Einkauf (0004): A im eigenen Haushalt
  ka := gen_random_uuid(); sa := gen_random_uuid(); la := gen_random_uuid(); ea := gen_random_uuid();
  ia := extensions.uuid_generate_v5(ns, ha::text || ':item:milch');
  insert into homebase.categories (id, household_id, name) values (ka, ha, 'Milchprodukte');
  insert into homebase.stores (id, household_id, name) values (sa, ha, 'Markt');
  insert into homebase.items (id, household_id, name, name_key, category_id, updated_at)
    values (ia, ha, 'Milch', 'milch', ka, '2004-01-01');
  insert into homebase.shopping_lists (id, household_id, name) values (la, ha, 'Wocheneinkauf');
  insert into homebase.shopping_list_entries (id, household_id, list_id, item_id, quantity, unit, category_id, store_id,
                                              updated_at)
    values (ea, ha, la, ia, 2, 'l', ka, sa, '2004-01-01');
  perform pg_temp.pruefe((select created_by from homebase.shopping_list_entries where id = ea) = a
    and (select count(*) from homebase.items where household_id = ha) = 1,
    '29 A legt Kategorie, Geschäft, Artikel, Liste und Eintrag im eigenen Haushalt an');

  begin
    insert into homebase.items (id, household_id, name, name_key) values (gen_random_uuid(), ha, 'Milch', 'milch');
    raise exception 'FEHLER: 30 bekannter Artikel ohne seine feste ID (Duplikat) muss abgelehnt werden';
  exception when check_violation then null;
  end;

  update homebase.items set name = 'Hafermilch', name_key = 'hafermilch', updated_at = '2004-01-02' where id = ia;
  perform pg_temp.pruefe((select name_key from homebase.items where id = ia) = 'milch'
    and (select name from homebase.items where id = ia) = 'Hafermilch',
    '31 name_key bleibt fest, nur der Anzeigename ändert sich');

  update homebase.shopping_list_entries set household_id = hb, updated_at = '2004-01-02' where id = ea;
  perform pg_temp.pruefe((select household_id from homebase.shopping_list_entries where id = ea) = ha,
    '32 ein Eintrag wandert nie in einen anderen Haushalt (household_id unveränderlich)');

  begin
    update homebase.shopping_list_entries set quantity = 0, updated_at = '2004-01-03' where id = ea;
    raise exception 'FEHLER: 33 Menge 0 oder kleiner muss abgelehnt werden';
  exception when check_violation then null;
  end;

  begin
    delete from homebase.shopping_list_entries where id = ea;
    raise exception 'FEHLER: 34 echtes Löschen eines Eintrags muss verboten sein';
  exception when insufficient_privilege then null;
  end;

  with r as (
    insert into homebase.shopping_list_entries (id, household_id, list_id, item_id, quantity, unit, checked_at,
                                                checked_by, updated_at)
      values (ea, ha, la, ia, 3, 'l', '2004-02-01', a, '2004-02-01')
    on conflict (id) do update set quantity = excluded.quantity, unit = excluded.unit,
      checked_at = excluded.checked_at, checked_by = excluded.checked_by, updated_at = excluded.updated_at
    returning id, updated_at
  ) select count(*) into n from r;
  perform pg_temp.pruefe(n = 1 and (select quantity from homebase.shopping_list_entries where id = ea) = 3,
    '35 Upsert eines Eintrags (so lädt die App hoch) klappt und gibt die Zeile zurück');

  with r as (
    insert into homebase.shopping_list_entries (id, household_id, list_id, item_id, quantity, updated_at)
      values (ea, ha, la, ia, 9, '2004-01-15')
    on conflict (id) do update set quantity = excluded.quantity, updated_at = excluded.updated_at
    returning id, updated_at
  ) select count(*) into n from r;
  perform pg_temp.pruefe(n = 0 and (select quantity from homebase.shopping_list_entries where id = ea) = 3,
    '36 älterer Upsert eines Eintrags wird verworfen (Konflikt verloren)');

  -- ---------------------------------------------------------------- Einkauf: B sieht und ändert nichts von A
  perform pg_temp.als(b);
  perform pg_temp.pruefe(
        not exists (select 1 from homebase.categories            where household_id = ha)
    and not exists (select 1 from homebase.stores                where household_id = ha)
    and not exists (select 1 from homebase.items                 where household_id = ha)
    and not exists (select 1 from homebase.shopping_lists        where household_id = ha)
    and not exists (select 1 from homebase.shopping_list_entries where household_id = ha),
    '37 B sieht keine Einkaufsdaten von A');

  begin
    insert into homebase.shopping_lists (id, household_id, name) values (gen_random_uuid(), ha, 'eingeschleust');
    raise exception 'FEHLER: 38 B darf keine Liste in A''s Haushalt anlegen';
  exception when insufficient_privilege then null;
  end;

  update homebase.shopping_list_entries set quantity = 99, updated_at = '2100-01-01' where id = ea;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '39 B kann A''s Eintrag nicht ändern');

  -- B legt im eigenen Haushalt einen Artikel an und versucht, ihn auf A's Liste zu setzen
  kb := gen_random_uuid();
  ib := extensions.uuid_generate_v5(ns, hb::text || ':item:brot');
  insert into homebase.categories (id, household_id, name) values (kb, hb, 'Backwaren');
  insert into homebase.items (id, household_id, name, name_key, category_id) values (ib, hb, 'Brot', 'brot', kb);
  begin
    insert into homebase.shopping_list_entries (id, household_id, list_id, item_id)
      values (gen_random_uuid(), hb, la, ib);
    raise exception 'FEHLER: 40 ein Eintrag darf nicht auf eine Liste aus einem anderen Haushalt verweisen';
  exception when foreign_key_violation then null;
  end;

  -- ---------------------------------------------------------------- Einkauf: A darf nicht auf B's Daten verweisen
  perform pg_temp.als(a);
  begin
    update homebase.shopping_list_entries set category_id = kb, updated_at = '2004-03-01' where id = ea;
    raise exception 'FEHLER: 41 ein Eintrag darf nicht auf eine Kategorie aus einem anderen Haushalt verweisen';
  exception when foreign_key_violation then null;
  end;

  -- ---------------------------------------------------------------- Umbenennen per Umzug (0005)
  -- A benennt "Milch" in "Hafermilch" um: neuer Artikel, alter zeigt darauf und ist gelöscht
  im := extensions.uuid_generate_v5(ns, ha::text || ':item:hafermilch');
  insert into homebase.items (id, household_id, name, name_key, sort_order, updated_at)
    values (im, ha, 'Hafermilch', 'hafermilch', 10, '2004-05-01');
  update homebase.items set merged_into = im, merged_at = '2004-05-01', deleted_at = '2004-05-01',
    updated_at = '2004-05-01' where id = ia;
  perform pg_temp.pruefe((select merged_into from homebase.items where id = ia) = im
    and (select deleted_at from homebase.items where id = ia) is not null,
    '43 Umzug: alter Artikel zeigt auf den neuen und ist gelöscht');

  -- Ein Gerät, das offline war, lädt den alten Artikel "lebendig" hoch (kennt den Umzug nicht)
  with r as (
    insert into homebase.items (id, household_id, name, name_key, use_count, deleted_at, merged_into, merged_at, updated_at)
      values (ia, ha, 'Milch', 'milch', 5, null, null, null, '2004-06-01')
    on conflict (id) do update set use_count = excluded.use_count, deleted_at = excluded.deleted_at,
      merged_into = excluded.merged_into, merged_at = excluded.merged_at, updated_at = excluded.updated_at
    returning id
  ) select count(*) into n from r;
  perform pg_temp.pruefe(n = 1 and (select merged_into from homebase.items where id = ia) = im
    and (select deleted_at from homebase.items where id = ia) is not null,
    '44 veraltete Fassung eines Offline-Geräts holt den umgezogenen Artikel nicht zurück');

  -- Ältere App-Version (kennt merged_* nicht, schickt nur deleted_at = null)
  update homebase.items set deleted_at = null, updated_at = '2004-06-02' where id = ia;
  perform pg_temp.pruefe((select deleted_at from homebase.items where id = ia) is not null,
    '45 ein zusammengeführter Artikel bleibt gelöscht, auch für ältere App-Versionen');

  -- Wer den Umzug kennt (gleiches merged_at), darf den alten Artikel bewusst wiederbeleben
  update homebase.items set merged_into = null, deleted_at = null, updated_at = '2004-07-01' where id = ia;
  perform pg_temp.pruefe((select merged_into from homebase.items where id = ia) is null
    and (select deleted_at from homebase.items where id = ia) is null,
    '46 bewusstes Wiederbeleben (Umzug bekannt) ist erlaubt');

  begin
    update homebase.items set merged_into = ia, merged_at = '2004-08-01', deleted_at = '2004-08-01',
      updated_at = '2004-08-01' where id = ia;
    raise exception 'FEHLER: 47 ein Artikel darf nicht in sich selbst umziehen';
  exception when check_violation then null;
  end;

  set constraints homebase.items_merged_into_fk immediate;
  begin
    update homebase.items set merged_into = ib, merged_at = '2004-08-02', deleted_at = '2004-08-02',
      updated_at = '2004-08-02' where id = im;
    raise exception 'FEHLER: 48 ein Umzug darf nicht auf einen Artikel aus einem anderen Haushalt zeigen';
  exception when foreign_key_violation then null;
  end;

  -- ---------------------------------------------------------------- Prioritäten und gemerktes Geschäft (0006)
  pa := gen_random_uuid();
  insert into homebase.shopping_priorities (id, household_id, name, sort_order, color, icon)
    values (pa, ha, 'Dringend', 10, 'rot', 'alert');
  update homebase.shopping_list_entries set priority_id = pa, updated_at = '2004-09-01' where id = ea;
  update homebase.items set default_store_id = sa, updated_at = '2004-09-01' where id = im;
  perform pg_temp.pruefe((select priority_id from homebase.shopping_list_entries where id = ea) = pa
    and (select default_store_id from homebase.items where id = im) = sa
    and (select created_by from homebase.shopping_priorities where id = pa) = a,
    '49 A legt eine Priorität an, weist sie einem Eintrag zu und ein Artikel merkt sich ein Geschäft');

  begin
    insert into homebase.shopping_priorities (id, household_id, name, color) values (gen_random_uuid(), ha, 'Bunt', 'pink');
    raise exception 'FEHLER: 50 eine Farbe außerhalb der festen Liste muss abgelehnt werden';
  exception when check_violation then null;
  end;

  begin
    delete from homebase.shopping_priorities where id = pa;
    raise exception 'FEHLER: 51 echtes Löschen einer Priorität muss verboten sein';
  exception when insufficient_privilege then null;
  end;

  -- B: sieht nichts von A, darf nichts in A's Haushalt anlegen; legt eigene Priorität und eigenes Geschäft an
  perform pg_temp.als(b);
  perform pg_temp.pruefe(not exists (select 1 from homebase.shopping_priorities where household_id = ha),
    '52 B sieht keine Prioritäten von A');

  begin
    insert into homebase.shopping_priorities (id, household_id, name) values (gen_random_uuid(), ha, 'eingeschleust');
    raise exception 'FEHLER: 53 B darf keine Priorität in A''s Haushalt anlegen';
  exception when insufficient_privilege then null;
  end;

  -- 57: B kann eine Priorität von A weder umbenennen noch löschen noch in den eigenen Haushalt ziehen
  -- (die Zeile ist für B unsichtbar → das Update trifft 0 Zeilen; Ergebnis prüft A weiter unten)
  update homebase.shopping_priorities
    set name = 'übernommen', deleted_at = '2004-09-03', household_id = hb, updated_at = '2004-09-03'
    where id = pa;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '57 B darf keine Priorität aus A''s Haushalt ändern');

  pb := gen_random_uuid();
  sb := gen_random_uuid();
  insert into homebase.shopping_priorities (id, household_id, name) values (pb, hb, 'Später');
  insert into homebase.stores (id, household_id, name) values (sb, hb, 'Laden B');

  -- 58: B kann die eigene Priorität nicht in A's Haushalt verschieben (household_id bleibt fest, wie bei 32)
  update homebase.shopping_priorities set household_id = ha, updated_at = '2004-09-03' where id = pb;
  perform pg_temp.pruefe((select household_id from homebase.shopping_priorities where id = pb) = hb,
    '58 eine Priorität wandert nie in einen anderen Haushalt');

  -- A: Priorität ist unverändert (gegenprobe zu 57); darf nicht auf Priorität oder Geschäft aus B's Haushalt verweisen
  perform pg_temp.als(a);
  perform pg_temp.pruefe((select name = 'Dringend' and deleted_at is null and household_id = ha
      from homebase.shopping_priorities where id = pa),
    '59 A''s Priorität ist nach dem Versuch von B unverändert');
  begin
    update homebase.shopping_list_entries set priority_id = pb, updated_at = '2004-09-02' where id = ea;
    raise exception 'FEHLER: 54 ein Eintrag darf nicht auf eine Priorität aus einem anderen Haushalt verweisen';
  exception when foreign_key_violation then null;
  end;

  begin
    update homebase.items set default_store_id = sb, updated_at = '2004-09-02' where id = im;
    raise exception 'FEHLER: 55 ein Artikel darf sich kein Geschäft aus einem anderen Haushalt merken';
  exception when foreign_key_violation then null;
  end;

  -- ---------------------------------------------------------------- Bilder (0007)
  -- Supabase sperrt direktes Löschen in storage.objects (Schutz-Trigger). Für diesen Test wird die Sperre
  -- nur innerhalb dieser Transaktion aufgehoben, damit die eigentlichen Lösch-Regeln geprüft werden können.
  perform set_config('storage.allow_delete_query', 'true', true);

  -- A (noch angemeldet): Bild im eigenen Ordner, Artikel und Kategorie merken sich den Pfad
  fa := ha::text || '/einkauf/' || gen_random_uuid()::text || '.webp';
  insert into storage.objects (bucket_id, name) values ('homebase-files', fa);
  update homebase.items set image_path = fa, updated_at = '2005-01-01' where id = im;
  update homebase.categories set image_path = fa, updated_at = '2100-01-01' where id = ka;  -- Kategorie wurde mit now() angelegt
  perform pg_temp.pruefe((select image_path from homebase.items where id = im) = fa
    and (select image_path from homebase.categories where id = ka) = fa
    and exists (select 1 from storage.objects where bucket_id = 'homebase-files' and name = fa),
    '60 A lädt ein Bild in den eigenen Ordner, Artikel und Kategorie merken sich den Pfad');

  begin
    update homebase.items set image_path = hb::text || '/einkauf/' || gen_random_uuid()::text || '.webp',
      updated_at = '2005-01-02' where id = im;
    raise exception 'FEHLER: 61 ein Bildpfad darf nicht in den Ordner eines anderen Haushalts zeigen';
  exception when check_violation then null;
  end;

  begin
    update homebase.categories set image_path = 'https://example.invalid/bild.webp', updated_at = '2100-01-02'
      where id = ka;
    raise exception 'FEHLER: 62 ein Bildpfad in falscher Form muss abgelehnt werden';
  exception when check_violation then null;
  end;

  begin
    insert into storage.objects (bucket_id, name)
      values ('homebase-files', hc::text || '/einkauf/' || gen_random_uuid()::text || '.webp');
    raise exception 'FEHLER: 63 Hochladen in den Ordner eines Haushalts ohne Mitgliedschaft muss verboten sein';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into storage.objects (bucket_id, name)
      values ('homebase-files', ha::text || '/finanzen/' || gen_random_uuid()::text || '.pdf');
    raise exception 'FEHLER: 64 Pfad außerhalb des Musters (anderer Ordner, anderer Typ) muss abgelehnt werden';
  exception when insufficient_privilege then null;
  end;

  update storage.objects set name = ha::text || '/einkauf/' || gen_random_uuid()::text || '.webp'
    where bucket_id = 'homebase-files' and name = fa;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '65 ein hochgeladenes Bild kann nicht überschrieben oder umbenannt werden');

  -- B: sieht nichts von A, kann nichts in A's Ordner ablegen oder dort löschen; eigenes Bild klappt
  perform pg_temp.als(b);
  perform pg_temp.pruefe(not exists (select 1 from storage.objects where bucket_id = 'homebase-files'
      and name like ha::text || '/%'),
    '66 B sieht keine Bilder von A');

  begin
    insert into storage.objects (bucket_id, name)
      values ('homebase-files', ha::text || '/einkauf/' || gen_random_uuid()::text || '.webp');
    raise exception 'FEHLER: 67 B darf kein Bild in A''s Ordner hochladen';
  exception when insufficient_privilege then null;
  end;

  delete from storage.objects where bucket_id = 'homebase-files' and name = fa;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '68 B darf kein Bild von A löschen');

  fb := hb::text || '/einkauf/' || gen_random_uuid()::text || '.jpg';
  insert into storage.objects (bucket_id, name) values ('homebase-files', fb);
  update homebase.categories set image_path = fb, updated_at = '2100-01-03' where id = kb;
  perform pg_temp.pruefe((select image_path from homebase.categories where id = kb) = fb,
    '69 B lädt ein eigenes Bild hoch und die eigene Kategorie merkt es sich');

  -- A: eigenes Bild ist noch da (Gegenprobe zu 68), B's Bild unsichtbar; A darf das eigene Bild löschen
  perform pg_temp.als(a);
  perform pg_temp.pruefe(exists (select 1 from storage.objects where bucket_id = 'homebase-files' and name = fa)
    and not exists (select 1 from storage.objects where bucket_id = 'homebase-files' and name = fb),
    '70 A''s Bild ist nach dem Versuch von B noch da, B''s Bild sieht A nicht');

  delete from storage.objects where bucket_id = 'homebase-files' and name = fa;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1, '71 A darf das eigene Bild löschen');

  -- ---------------------------------------------------------------- Vorrat (0008)
  -- A (noch angemeldet): Lagerort und Posten im eigenen Haushalt
  oa := gen_random_uuid();
  va := gen_random_uuid();
  insert into homebase.storage_locations (id, household_id, name, sort_order, icon) values (oa, ha, 'Kühlschrank', 10, 'fridge');
  insert into homebase.pantry_stock (id, household_id, item_id, location_id, quantity, unit, expires_on)
    values (va, ha, im, oa, 2, 'l', '2026-12-20');
  perform pg_temp.pruefe((select created_by from homebase.pantry_stock where id = va) = a
    and (select created_by from homebase.storage_locations where id = oa) = a,
    '74 A legt einen Lagerort und einen Posten an, created_by setzt der Server');

  begin
    update homebase.pantry_stock set quantity = 0, updated_at = '2100-02-01' where id = va;
    raise exception 'FEHLER: 75 eine Menge von 0 oder weniger muss abgelehnt werden';
  exception when check_violation then null;
  end;

  begin
    update homebase.pantry_stock set expires_on = '1900-01-01', updated_at = '2100-02-02' where id = va;
    raise exception 'FEHLER: 76 ein unsinniges Ablaufdatum muss abgelehnt werden';
  exception when check_violation then null;
  end;

  begin
    delete from homebase.pantry_stock where id = va;
    raise exception 'FEHLER: 77 echtes Löschen eines Postens muss verboten sein (Aufgebraucht = deleted_at)';
  exception when insufficient_privilege then null;
  end;

  -- B: sieht nichts von A, darf nichts in A's Haushalt anlegen oder ändern
  perform pg_temp.als(b);
  perform pg_temp.pruefe(
        not exists (select 1 from homebase.storage_locations where household_id = ha)
    and not exists (select 1 from homebase.pantry_stock      where household_id = ha),
    '78 B sieht keine Lagerorte und keinen Vorrat von A');

  begin
    insert into homebase.pantry_stock (id, household_id, item_id) values (gen_random_uuid(), ha, im);
    raise exception 'FEHLER: 79 B darf keinen Posten in A''s Haushalt anlegen';
  exception when insufficient_privilege then null;
  end;

  update homebase.pantry_stock set quantity = 99, deleted_at = '2100-02-03', updated_at = '2100-02-03' where id = va;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '80 B kann A''s Posten weder ändern noch als aufgebraucht markieren');

  begin
    insert into homebase.pantry_stock (id, household_id, item_id) values (gen_random_uuid(), hb, im);
    raise exception 'FEHLER: 81 ein Posten darf nicht auf einen Artikel aus einem anderen Haushalt verweisen';
  exception when foreign_key_violation then null;
  end;

  -- B legt eigenen Lagerort und Posten an; der Posten wandert nie in A's Haushalt
  ob := gen_random_uuid();
  vb := gen_random_uuid();
  insert into homebase.storage_locations (id, household_id, name) values (ob, hb, 'Keller B');
  insert into homebase.pantry_stock (id, household_id, item_id, location_id, quantity, unit)
    values (vb, hb, ib, ob, 1, 'Stück');
  update homebase.pantry_stock set household_id = ha, updated_at = '2100-02-04' where id = vb;
  perform pg_temp.pruefe((select household_id from homebase.pantry_stock where id = vb) = hb,
    '82 ein Posten wandert nie in einen anderen Haushalt');

  -- A: eigener Posten unverändert (Gegenprobe zu 80); darf nicht auf B's Lagerort verweisen
  perform pg_temp.als(a);
  perform pg_temp.pruefe((select quantity = 2 and deleted_at is null from homebase.pantry_stock where id = va),
    '83 A''s Posten ist nach dem Versuch von B unverändert');
  begin
    update homebase.pantry_stock set location_id = ob, updated_at = '2100-02-05' where id = va;
    raise exception 'FEHLER: 84 ein Posten darf nicht auf einen Lagerort aus einem anderen Haushalt verweisen';
  exception when foreign_key_violation then null;
  end;

  -- ---------------------------------------------------------------- Mindestbestand (0009)
  -- A (angemeldet): Mindestbestand mit Ziel-Liste im eigenen Haushalt
  ma := gen_random_uuid();
  insert into homebase.pantry_minimums (id, household_id, item_id, quantity, unit, target_list_id)
    values (ma, ha, im, 1, 'l', la);
  perform pg_temp.pruefe((select created_by from homebase.pantry_minimums where id = ma) = a,
    '86 A legt einen Mindestbestand an, created_by setzt der Server');

  begin
    update homebase.pantry_minimums set quantity = 0, updated_at = '2100-03-01' where id = ma;
    raise exception 'FEHLER: 87 ein Mindestbestand von 0 oder weniger muss abgelehnt werden';
  exception when check_violation then null;
  end;

  begin
    insert into homebase.pantry_minimums (id, household_id, item_id, quantity) values (gen_random_uuid(), ha, im, null);
    raise exception 'FEHLER: 88 ein Mindestbestand ohne Menge muss abgelehnt werden';
  exception when not_null_violation then null;
  end;

  begin
    delete from homebase.pantry_minimums where id = ma;
    raise exception 'FEHLER: 89 echtes Löschen eines Mindestbestands muss verboten sein (Entfernen = deleted_at)';
  exception when insufficient_privilege then null;
  end;

  -- B: sieht nichts von A, darf nichts in A's Haushalt anlegen oder ändern
  perform pg_temp.als(b);
  perform pg_temp.pruefe(not exists (select 1 from homebase.pantry_minimums where household_id = ha),
    '90 B sieht keinen Mindestbestand von A');

  begin
    insert into homebase.pantry_minimums (id, household_id, item_id, quantity) values (gen_random_uuid(), ha, im, 2);
    raise exception 'FEHLER: 91 B darf keinen Mindestbestand in A''s Haushalt anlegen';
  exception when insufficient_privilege then null;
  end;

  update homebase.pantry_minimums set quantity = 50, deleted_at = '2100-03-02', updated_at = '2100-03-02' where id = ma;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '92 B kann A''s Mindestbestand weder ändern noch entfernen');

  -- B legt eigene Liste und eigenen Mindestbestand an; dieser wandert nie in A's Haushalt
  lb := gen_random_uuid();
  mb := gen_random_uuid();
  insert into homebase.shopping_lists (id, household_id, name) values (lb, hb, 'Liste B');
  insert into homebase.pantry_minimums (id, household_id, item_id, quantity, target_list_id) values (mb, hb, ib, 3, lb);
  update homebase.pantry_minimums set household_id = ha, updated_at = '2100-03-03' where id = mb;
  perform pg_temp.pruefe((select household_id from homebase.pantry_minimums where id = mb) = hb,
    '93 ein Mindestbestand wandert nie in einen anderen Haushalt');

  -- A: eigener Mindestbestand unverändert (Gegenprobe zu 92); keine Verweise in B's Haushalt
  perform pg_temp.als(a);
  perform pg_temp.pruefe((select quantity = 1 and deleted_at is null from homebase.pantry_minimums where id = ma),
    '94 A''s Mindestbestand ist nach dem Versuch von B unverändert');
  begin
    update homebase.pantry_minimums set target_list_id = lb, updated_at = '2100-03-04' where id = ma;
    raise exception 'FEHLER: 95 ein Mindestbestand darf nicht auf eine Liste aus einem anderen Haushalt zeigen';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into homebase.pantry_minimums (id, household_id, item_id, quantity) values (gen_random_uuid(), ha, ib, 1);
    raise exception 'FEHLER: 96 ein Mindestbestand darf nicht auf einen Artikel aus einem anderen Haushalt zeigen';
  exception when foreign_key_violation then null;
  end;

  -- ---------------------------------------------------------------- Vorrat-Extras (0010)
  -- A (angemeldet): Gesamtbild des Lagerorts im Ordner "vorrat" des eigenen Haushalts
  fa := ha::text || '/vorrat/' || gen_random_uuid()::text || '.webp';
  insert into storage.objects (bucket_id, name) values ('homebase-files', fa);
  update homebase.storage_locations set image_path = fa, image_taken_at = '2026-12-19 10:00+00', updated_at = '2100-04-01'
    where id = oa;
  perform pg_temp.pruefe((select image_path = fa and image_taken_at is not null from homebase.storage_locations where id = oa)
    and exists (select 1 from storage.objects where bucket_id = 'homebase-files' and name = fa),
    '98 A lädt ein Gesamtbild in den Ordner "vorrat" hoch, der Lagerort merkt sich Pfad und Zeitpunkt');

  begin
    update homebase.storage_locations set image_path = hb::text || '/vorrat/' || gen_random_uuid()::text || '.webp',
      updated_at = '2100-04-02' where id = oa;
    raise exception 'FEHLER: 99 ein Lagerort-Bild darf nicht in den Ordner eines anderen Haushalts zeigen';
  exception when check_violation then null;
  end;

  begin
    update homebase.storage_locations set image_path = null, image_taken_at = '2026-12-19 10:00+00',
      updated_at = '2100-04-03' where id = oa;
    raise exception 'FEHLER: 100 ein Aufnahmezeitpunkt ohne Bild muss abgelehnt werden';
  exception when check_violation then null;
  end;

  begin
    insert into storage.objects (bucket_id, name)
      values ('homebase-files', ha::text || '/vorrat/' || gen_random_uuid()::text || '.gif');
    raise exception 'FEHLER: 101 im Ordner "vorrat" gelten dieselben Dateitypen wie im Einkauf';
  exception when insufficient_privilege then null;
  end;

  begin
    update homebase.pantry_stock set outcome = 'verschenkt', updated_at = '2100-04-04' where id = va;
    raise exception 'FEHLER: 102 outcome darf nur "aufgebraucht" oder "weggeworfen" sein';
  exception when check_violation then null;
  end;
  update homebase.pantry_stock set outcome = 'weggeworfen', deleted_at = '2100-04-05', stored_on = '2026-12-01',
    updated_at = '2100-04-05' where id = va;
  perform pg_temp.pruefe((select outcome = 'weggeworfen' and stored_on = '2026-12-01' from homebase.pantry_stock where id = va),
    '103 A markiert den eigenen Posten als weggeworfen und setzt "Im Vorrat seit"');

  begin
    update homebase.items set shelf_life_days = 0, updated_at = '2005-02-01' where id = im;
    raise exception 'FEHLER: 104 eine Haltbarkeit von 0 Tagen (oder über 10 Jahren) muss abgelehnt werden';
  exception when check_violation then null;
  end;

  -- B: sieht A's Gesamtbild nicht und darf nichts in A's Ordner "vorrat" ablegen
  perform pg_temp.als(b);
  begin
    insert into storage.objects (bucket_id, name)
      values ('homebase-files', ha::text || '/vorrat/' || gen_random_uuid()::text || '.webp');
    raise exception 'FEHLER: 105 B darf kein Gesamtbild in A''s Ordner "vorrat" hochladen';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.pruefe(not exists (select 1 from storage.objects where bucket_id = 'homebase-files' and name = fa),
    '106 B sieht A''s Gesamtbild nicht');
  perform pg_temp.als(a);

  -- ---------------------------------------------------------------- mehrere Haushalte (0011)
  perform pg_temp.als(a);
  hx := gen_random_uuid();
  perform pg_temp.pruefe(homebase.create_household(hx, '  Familie  ') = hx,
    '107 A legt per Funktion einen weiteren Haushalt an');
  perform pg_temp.pruefe((select name from homebase.households where id = hx) = 'Familie'
      and homebase_private.is_household_owner(hx) and homebase_private.can_write(hx),
    '108 A ist Eigentümer des neuen Haushalts (Name ohne Leerzeichen am Rand)');
  perform pg_temp.pruefe(homebase.create_household(hx, 'Familie') = hx
      and (select count(*) from homebase.household_members where household_id = hx) = 1,
    '109 ein wiederholter Aufruf legt nichts doppelt an');
  perform pg_temp.pruefe((select count(*) from homebase.households where deleted_at is null) = 2,
    '110 A sieht jetzt zwei Haushalte');

  begin
    perform homebase.create_household(hc, 'vorab belegt');
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'invalid_id',
    '111 eine feste ID (hier die des persönlichen Haushalts von C) wird abgelehnt');
  begin
    perform homebase.create_household(gen_random_uuid(), '   ');
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'invalid_name', '112 ein leerer Name wird abgelehnt');

  update homebase.household_members set role = 'guest', updated_at = '2100-01-01'
   where household_id = hx and user_id = a;
  perform pg_temp.pruefe(homebase_private.is_household_owner(hx),
    '113 A kann die eigene Rolle nicht direkt ändern (Haushalt bleibt nie ohne Eigentümer)');
  begin
    insert into homebase.household_members (id, household_id, user_id, role) values (gen_random_uuid(), hx, b, 'member');
    raise exception 'FEHLER: 114 A darf niemanden direkt in den weiteren Haushalt eintragen';
  exception when insufficient_privilege then null;
  end;

  perform homebase.rename_household(hx, ' Familie 2 ');
  perform pg_temp.pruefe((select name from homebase.households where id = hx) = 'Familie 2',
    '115 der Eigentümer kann den weiteren Haushalt über die Funktion umbenennen');
  update homebase.households set name = 'direkt', updated_at = '2100-01-01' where id = hx;
  update homebase.households set deleted_at = now(), updated_at = '2100-01-02' where id = hx;
  perform pg_temp.pruefe((select name = 'Familie 2' and deleted_at is null from homebase.households where id = hx),
    '116 einen weiteren Haushalt kann man nicht direkt umbenennen oder löschen (nur über die Funktionen)');
  begin
    update homebase.households set deleted_at = now(), updated_at = '2100-01-03' where id = ha;
    raise exception 'FEHLER: 130 der persönliche Haushalt darf nicht direkt gelöscht werden';
  exception when insufficient_privilege then null;
  end;
  begin
    perform homebase.delete_household(ha);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'personal_household', '117 der persönliche Haushalt lässt sich nicht löschen');

  lx := gen_random_uuid();
  insert into homebase.shopping_lists (id, household_id, name) values (lx, hx, 'Familienliste');

  perform pg_temp.als(b);
  perform pg_temp.pruefe(not exists (select 1 from homebase.households where id = hx)
      and not exists (select 1 from homebase.shopping_lists where id = lx),
    '118 B sieht A''s weiteren Haushalt und dessen Inhalte nicht');
  begin
    perform homebase.create_household(hx, 'gekapert');
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'id_taken', '119 B kann die ID von A''s Haushalt nicht übernehmen');
  begin
    perform homebase.delete_household(hx);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'not_owner', '120 B kann A''s Haushalt nicht löschen');
  begin
    perform homebase.rename_household(hx, 'gekapert');
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'not_owner', '131 B kann A''s Haushalt nicht umbenennen');
  hy := gen_random_uuid();
  perform homebase.create_household(hy, 'B weiterer');

  perform pg_temp.als(a);
  perform pg_temp.pruefe(not exists (select 1 from homebase.households where id = hy),
    '121 A sieht B''s weiteren Haushalt nicht');

  update homebase.profiles set default_household_id = hx, updated_at = '2100-01-01' where id = a;
  perform homebase.delete_household(hx);
  perform pg_temp.pruefe(not homebase_private.is_household_member(hx) and not homebase_private.can_write(hx)
      and not exists (select 1 from homebase.households where id = hx),
    '122 nach dem Löschen hat niemand mehr Zugriff auf den Haushalt');
  perform pg_temp.pruefe(exists (select 1 from homebase.household_members
      where household_id = hx and user_id = a and deleted_at is not null),
    '123 A sieht die eigene beendete Mitgliedschaft (daran räumt die App das Gerät auf)');
  perform pg_temp.pruefe(not exists (select 1 from homebase.shopping_lists where id = lx),
    '124 Inhalte des gelöschten Haushalts sind unsichtbar');
  begin
    insert into homebase.shopping_lists (id, household_id, name) values (gen_random_uuid(), hx, 'nachträglich');
    raise exception 'FEHLER: 125 in einen gelöschten Haushalt darf nichts mehr hochgeladen werden';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.pruefe((select default_household_id from homebase.profiles where id = a) is null,
    '126 der Standard-Haushalt zeigt nicht mehr auf den gelöschten');
  perform pg_temp.pruefe(homebase_private.is_household_owner(ha) and homebase_private.can_write(ha),
    '127 der persönliche Haushalt bleibt unberührt');

  for i in 1..20 loop
    perform homebase.create_household(gen_random_uuid(), 'Haushalt ' || i);
  end loop;
  begin
    perform homebase.create_household(gen_random_uuid(), 'einer zu viel');
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'too_many_households', '128 mehr als 20 weitere Haushalte werden abgelehnt');

  -- ---------------------------------------------------------------- nicht angemeldet (anon): kein Zugriff
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
  begin
    perform 1 from homebase.households;
    raise exception 'FEHLER: 21 Nicht angemeldete Besucher dürfen nichts lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from homebase.shopping_list_entries;
    raise exception 'FEHLER: 42 Nicht angemeldete Besucher dürfen keine Einkaufsdaten lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from homebase.shopping_priorities;
    raise exception 'FEHLER: 56 Nicht angemeldete Besucher dürfen keine Prioritäten lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from homebase.pantry_stock;
    raise exception 'FEHLER: 85 Nicht angemeldete Besucher dürfen keinen Vorrat lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from homebase.pantry_minimums;
    raise exception 'FEHLER: 97 Nicht angemeldete Besucher dürfen keinen Mindestbestand lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from storage.objects where bucket_id = 'homebase-files';
    perform pg_temp.pruefe(n = 0, '72 Nicht angemeldete Besucher dürfen keine Bilder sehen');
  exception when insufficient_privilege then null;  -- gar kein Leserecht ist ebenso in Ordnung
  end;
  begin
    perform homebase_private.is_household_member(ha);
    raise exception 'FEHLER: 22 Nicht angemeldete Besucher dürfen die Rechte-Funktionen nicht aufrufen';
  exception when insufficient_privilege then null;
  end;

  begin
    perform homebase.create_household(gen_random_uuid(), 'anonym');
    raise exception 'FEHLER: 129 Nicht angemeldete Besucher dürfen keine Haushalte anlegen';
  exception when insufficient_privilege then null;
  end;

  raise notice 'Alle 131 Rechte-Tests bestanden.';
end $$;

select 'Alle 131 Rechte-Tests bestanden' as ergebnis;

rollback;

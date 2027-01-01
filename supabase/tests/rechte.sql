-- =====================================================================================================
-- Rechte-Tests für Fundament, Einkauf, Vorrat, Aufgaben, Notizen, Kalender, Finanzen, Rezepte, Push und Aufräumen (Phase 1b, erweitert um 0003 bis 0030)
-- Spielt die Testnutzer A bis W und weitere durch. Alles läuft in EINER Transaktion und wird am Ende mit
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
   'test-b@homebase.invalid', '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'cccccccc-0000-4000-8000-000000000003', 'authenticated', 'authenticated',
   'test-c@homebase.invalid', '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'dddddddd-0000-4000-8000-000000000004', 'authenticated', 'authenticated',
   'test-d@homebase.invalid', '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'eeeeeeee-0000-4000-8000-000000000005', 'authenticated', 'authenticated',
   'test-e@homebase.invalid', '{}', '{}', now(), now());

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

-- Fingerabdruck aller Daten außerhalb der genannten Haushalte (0015): ändert sich eine Zeile, ändert er sich
create function pg_temp.abdruck(ohne uuid[], ohne_konto uuid) returns jsonb language plpgsql as $$
declare
  tbl text; teil text; alles jsonb := '{}';
begin
  foreach tbl in array array['household_members', 'household_invitations', 'categories', 'stores', 'items', 'shopping_lists',
    'shopping_list_entries', 'shopping_priorities', 'storage_locations', 'pantry_stock', 'pantry_minimums',
    'tasks', 'task_completions', 'task_categories', 'notes', 'calendar_events', 'calendar_event_changes', 'finance_entries',
    'recipes', 'recipe_ingredients', 'meal_plan_entries', 'cleaning_duty'] loop
    execute format('select md5(coalesce(string_agg(x::text, ''|'' order by x.id), '''')) from homebase.%I x where x.household_id <> all ($1)', tbl)
      into teil using ohne;
    alles := alles || jsonb_build_object(tbl, teil);
  end loop;
  return alles || jsonb_build_object(
    'households', (select md5(coalesce(string_agg(x::text, '|' order by x.id), '')) from homebase.households x where x.id <> all (ohne)),
    'profiles', (select md5(coalesce(string_agg(x::text, '|' order by x.id), '')) from homebase.profiles x where x.id <> ohne_konto),
    'users', (select md5(coalesce(string_agg(x.id::text || coalesce(x.updated_at::text, ''), '|' order by x.id), '')) from auth.users x where x.id <> ohne_konto),
    'dateien', (select md5(coalesce(string_agg(x.id::text || x.name, '|' order by x.id), '')) from storage.objects x));
end $$;

-- Spätere Änderungszeiten: Der Server kürzt alles, was mehr als einen Tag voraus ist (0024). Deshalb rücken die Tage aus dem Jahr
-- 2100 in die nächsten 24 Stunden, in derselben Reihenfolge. 2099 bleibt „älter“.
create function pg_temp.z(t timestamptz) returns timestamptz language sql stable as $$
  select now() + interval '1 hour' + (t - timestamptz '2100-01-01') / 200;
$$;

grant execute on function pg_temp.z(timestamptz), pg_temp.als(uuid), pg_temp.pruefe(boolean, text) to authenticated, anon, service_role;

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
  c     uuid := 'cccccccc-0000-4000-8000-000000000003';  -- Testnutzer C: neues Konto über homebase-join (0012)
  hs    uuid;   -- gemeinsamer Haushalt von A (0012)
  ls    uuid;   -- Liste darin (0012)
  hz    uuid;   -- weiterer Haushalt von C (0012)
  ma2   uuid;   -- A's Mitgliedschaft in hs (0012)
  d     uuid := 'dddddddd-0000-4000-8000-000000000004';  -- Testnutzer D: löscht sein Konto (0015)
  e     uuid := 'eeeeeeee-0000-4000-8000-000000000005';  -- Testnutzer E: bleibt (0015)
  hd    uuid;   -- persönlicher Haushalt von D (0015)
  hg    uuid := gen_random_uuid();   -- gemeinsamer Haushalt von D und E (0015)
  hq    uuid := gen_random_uuid();   -- Haushalt nur von D (0015)
  hu    uuid := gen_random_uuid();   -- Haushalt von D, E wurde entfernt (0015)
  hw    uuid := gen_random_uuid();   -- Haushalt von D mit E, schon früher gelöscht (0015)
  lg    uuid := gen_random_uuid();   -- Liste in hg (0015)
  ig    uuid;                        -- Artikel in hg (0015)
  eg    uuid := gen_random_uuid();   -- von D abgehakter Eintrag in hg (0015)
  me1   uuid;   -- E's Mitgliedschaft in hg (0015)
  vorher jsonb; -- fremde Daten vor dem Löschen (0015)
  mbx   uuid;   -- B's Mitgliedschaft in hs (0012)
  mcx   uuid;   -- C's Mitgliedschaft in hs (0012)
  code1 text;   -- Einladungscodes (0012)
  code2 text;
  code3 text;
  k     text;   -- Schlüssel für Fehlversuche (IP-Hash, 0012)
  res   jsonb;  -- Ergebnis einer Funktion (0012)
  hr    uuid;   -- Haushalt für die Realtime-Prüfungen (0013)
  md1   uuid;                        -- D's Mitgliedschaft in hg (0016)
  tg    uuid := gen_random_uuid();   -- gemeinsame Aufgabe von D in hg (0016)
  tp    uuid := gen_random_uuid();   -- private Aufgabe von D in hg, bleibt privat (0016)
  ts    uuid := gen_random_uuid();   -- private Aufgabe von D in hg, wird gemeinsam (0016)
  te    uuid := gen_random_uuid();   -- private Aufgabe von E in hg (0016)
  tu    uuid := gen_random_uuid();   -- private Aufgabe von E in hu, wo E entfernt wird (0016)
  cg    uuid := gen_random_uuid();   -- Erledigt-Eintrag zu tg (0016)
  cp    uuid := gen_random_uuid();   -- Erledigt-Eintrag zu tp (0016)
  cs    uuid := gen_random_uuid();   -- Erledigt-Eintrag zu ts (0016)
  tm    uuid := gen_random_uuid();   -- gemeinsame Aufgabe von D, die privat gestellt wird (0016)
  tv    uuid := gen_random_uuid();   -- private Aufgabe von D, offline gemeinsam und wieder privat (0016)
  tn    uuid := gen_random_uuid();   -- privat gestellt, bevor sie je hochgeladen war (0016)
  kg    uuid := gen_random_uuid();   -- Kategorie von D in hg (0017)
  kf    uuid := gen_random_uuid();   -- Kategorie von A in ha, fremd für D (0017)
  kq    uuid := gen_random_uuid();   -- Kategorie in hq, verschwindet mit D's Konto (0017)
  tr    uuid := gen_random_uuid();   -- Putzaufgabe reihum in hg (0017)
  tk    uuid := gen_random_uuid();   -- private Aufgabe von D mit Kategorie (0017)
  tw    uuid := gen_random_uuid();   -- Aufgabe zum Aufräumen unpassender Felder (0017)
  cr    uuid := gen_random_uuid();   -- Erledigt-Eintrag zu tr (0017)
  ng    uuid := gen_random_uuid();   -- gemeinsame Notiz von D in hg (0018)
  np    uuid := gen_random_uuid();   -- private Notiz von D in hg, bleibt privat (0018)
  nw    uuid := gen_random_uuid();   -- private Notiz von D in hg, wird gemeinsam (0018)
  nm    uuid := gen_random_uuid();   -- gemeinsame Notiz von D, die privat gestellt wird (0018)
  nn    uuid := gen_random_uuid();   -- privat gestellt, bevor sie je hochgeladen war (0018)
  nv    uuid := gen_random_uuid();   -- private Notiz von D, offline gemeinsam und wieder privat (0018)
  ne    uuid := gen_random_uuid();   -- private Notiz von E in hg (0018)
  nu    uuid := gen_random_uuid();   -- private Notiz von E in hu, wo E entfernt wird (0018)
  wg    text;   -- gemeinsames Notizfoto in hg (0019)
  wd    text;   -- privates Notizfoto von D in hg (0019)
  we    text;   -- privates Notizfoto von E in hg (0019)
  wu    text;   -- privates Notizfoto von E in hu, wo E entfernt wird (0019)
  ziel  text;   -- Pfad eines verbotenen Uploads (0019)
  zg    uuid := gen_random_uuid();   -- gemeinsame Terminserie von D in hg (0020)
  zp    uuid := gen_random_uuid();   -- private Terminserie von D in hg, bleibt privat (0020)
  zw    uuid := gen_random_uuid();   -- private Terminserie von D in hg, wird gemeinsam (0020)
  zm    uuid := gen_random_uuid();   -- gemeinsamer Termin von D, der privat gestellt wird (0020)
  zn    uuid := gen_random_uuid();   -- privat gestellt, bevor er je hochgeladen war (0020)
  zv    uuid := gen_random_uuid();   -- privater Termin von D, offline gemeinsam und wieder privat (0020)
  ze    uuid := gen_random_uuid();   -- privater Termin von E in hg (0020)
  zu    uuid := gen_random_uuid();   -- privater Termin von E in hu, wo E entfernt wird (0020)
  zq    uuid := gen_random_uuid();   -- Termin in hq, verschwindet mit D's Konto (0020)
  xg    uuid := gen_random_uuid();   -- geänderter Tag von zg (0020)
  xs    uuid := gen_random_uuid();   -- privat gemeinter Tag zu zg (0020)
  xp    uuid := gen_random_uuid();   -- geänderter Tag von zp (0020)
  xw    uuid := gen_random_uuid();   -- geänderter Tag von zw (0020)
  xm    uuid := gen_random_uuid();   -- abgesagter Tag von zm (0020)
  xn    uuid := gen_random_uuid();   -- geänderter Tag von zn (0020)
  yg    uuid := gen_random_uuid();   -- gemeinsamer Finanzeintrag von D in hg (0021)
  yp    uuid := gen_random_uuid();   -- privater Finanzeintrag von D in hg, bleibt privat (0021)
  yw    uuid := gen_random_uuid();   -- privater Finanzeintrag von D, wird gemeinsam (0021)
  ym    uuid := gen_random_uuid();   -- gemeinsamer Finanzeintrag von D, der privat gestellt wird (0021)
  yn    uuid := gen_random_uuid();   -- privat gestellt, bevor er je hochgeladen war (0021)
  yv    uuid := gen_random_uuid();   -- privater Finanzeintrag von D, offline gemeinsam und wieder privat (0021)
  ye    uuid := gen_random_uuid();   -- privater Finanzeintrag von E in hg (0021)
  yu    uuid := gen_random_uuid();   -- privater Finanzeintrag von E in hu, wo E entfernt wird (0021)
  yq    uuid := gen_random_uuid();   -- Finanzeintrag in hq, verschwindet mit D's Konto (0021)
  st    jsonb := '[{"from":"2026-01-01","cents":1399,"every":1,"due":"2026-01-27"},{"from":"2027-01-01","cents":1599,"every":1,"due":"2026-01-27"}]';
  leer  jsonb := '[{"from":"2000-01-01","cents":0,"every":1}]';  -- so sieht ein geleerter Rest aus (0021)
  falsch jsonb;                       -- unbrauchbare Stufen (0021)
begin
  -- ---------------------------------------------------------------- Bucket (0007), noch mit Admin-Rechten geprüft
  perform pg_temp.pruefe((select not public and file_size_limit = 5242880
      and allowed_mime_types @> array['image/webp', 'image/jpeg', 'image/png', 'audio/mp4', 'audio/webm']
      and cardinality(allowed_mime_types) = 5
      from storage.buckets where id = 'homebase-files'),
    '73 Bucket homebase-files ist privat, höchstens 5 MB, nur WebP/JPEG/PNG und seit 0026 MP4-/WebM-Audio');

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
  update homebase.households set name = 'gekapert', updated_at = pg_temp.z('2100-01-01') where id = ha;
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

  update homebase.shopping_list_entries set quantity = 99, updated_at = pg_temp.z('2100-01-01') where id = ea;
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
  update homebase.categories set image_path = fa, updated_at = pg_temp.z('2100-01-01') where id = ka;  -- Kategorie wurde mit now() angelegt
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
    update homebase.categories set image_path = 'https://example.invalid/bild.webp', updated_at = pg_temp.z('2100-01-02')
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
  update homebase.categories set image_path = fb, updated_at = pg_temp.z('2100-01-03') where id = kb;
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
    update homebase.pantry_stock set quantity = 0, updated_at = pg_temp.z('2100-02-01') where id = va;
    raise exception 'FEHLER: 75 eine Menge von 0 oder weniger muss abgelehnt werden';
  exception when check_violation then null;
  end;

  begin
    update homebase.pantry_stock set expires_on = '1900-01-01', updated_at = pg_temp.z('2100-02-02') where id = va;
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

  update homebase.pantry_stock set quantity = 99, deleted_at = pg_temp.z('2100-02-03'), updated_at = pg_temp.z('2100-02-03') where id = va;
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
  update homebase.pantry_stock set household_id = ha, updated_at = pg_temp.z('2100-02-04') where id = vb;
  perform pg_temp.pruefe((select household_id from homebase.pantry_stock where id = vb) = hb,
    '82 ein Posten wandert nie in einen anderen Haushalt');

  -- A: eigener Posten unverändert (Gegenprobe zu 80); darf nicht auf B's Lagerort verweisen
  perform pg_temp.als(a);
  perform pg_temp.pruefe((select quantity = 2 and deleted_at is null from homebase.pantry_stock where id = va),
    '83 A''s Posten ist nach dem Versuch von B unverändert');
  begin
    update homebase.pantry_stock set location_id = ob, updated_at = pg_temp.z('2100-02-05') where id = va;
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
    update homebase.pantry_minimums set quantity = 0, updated_at = pg_temp.z('2100-03-01') where id = ma;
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

  update homebase.pantry_minimums set quantity = 50, deleted_at = pg_temp.z('2100-03-02'), updated_at = pg_temp.z('2100-03-02') where id = ma;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '92 B kann A''s Mindestbestand weder ändern noch entfernen');

  -- B legt eigene Liste und eigenen Mindestbestand an; dieser wandert nie in A's Haushalt
  lb := gen_random_uuid();
  mb := gen_random_uuid();
  insert into homebase.shopping_lists (id, household_id, name) values (lb, hb, 'Liste B');
  insert into homebase.pantry_minimums (id, household_id, item_id, quantity, target_list_id) values (mb, hb, ib, 3, lb);
  update homebase.pantry_minimums set household_id = ha, updated_at = pg_temp.z('2100-03-03') where id = mb;
  perform pg_temp.pruefe((select household_id from homebase.pantry_minimums where id = mb) = hb,
    '93 ein Mindestbestand wandert nie in einen anderen Haushalt');

  -- A: eigener Mindestbestand unverändert (Gegenprobe zu 92); keine Verweise in B's Haushalt
  perform pg_temp.als(a);
  perform pg_temp.pruefe((select quantity = 1 and deleted_at is null from homebase.pantry_minimums where id = ma),
    '94 A''s Mindestbestand ist nach dem Versuch von B unverändert');
  begin
    update homebase.pantry_minimums set target_list_id = lb, updated_at = pg_temp.z('2100-03-04') where id = ma;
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
  update homebase.storage_locations set image_path = fa, image_taken_at = '2026-12-19 10:00+00', updated_at = pg_temp.z('2100-04-01')
    where id = oa;
  perform pg_temp.pruefe((select image_path = fa and image_taken_at is not null from homebase.storage_locations where id = oa)
    and exists (select 1 from storage.objects where bucket_id = 'homebase-files' and name = fa),
    '98 A lädt ein Gesamtbild in den Ordner "vorrat" hoch, der Lagerort merkt sich Pfad und Zeitpunkt');

  begin
    update homebase.storage_locations set image_path = hb::text || '/vorrat/' || gen_random_uuid()::text || '.webp',
      updated_at = pg_temp.z('2100-04-02') where id = oa;
    raise exception 'FEHLER: 99 ein Lagerort-Bild darf nicht in den Ordner eines anderen Haushalts zeigen';
  exception when check_violation then null;
  end;

  begin
    update homebase.storage_locations set image_path = null, image_taken_at = '2026-12-19 10:00+00',
      updated_at = pg_temp.z('2100-04-03') where id = oa;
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
    update homebase.pantry_stock set outcome = 'verschenkt', updated_at = pg_temp.z('2100-04-04') where id = va;
    raise exception 'FEHLER: 102 outcome darf nur "aufgebraucht" oder "weggeworfen" sein';
  exception when check_violation then null;
  end;
  update homebase.pantry_stock set outcome = 'weggeworfen', deleted_at = pg_temp.z('2100-04-05'), stored_on = '2026-12-01',
    updated_at = pg_temp.z('2100-04-05') where id = va;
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

  update homebase.household_members set role = 'guest', updated_at = pg_temp.z('2100-01-01')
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
  update homebase.households set name = 'direkt', updated_at = pg_temp.z('2100-01-01') where id = hx;
  update homebase.households set deleted_at = now(), updated_at = pg_temp.z('2100-01-02') where id = hx;
  perform pg_temp.pruefe((select name = 'Familie 2' and deleted_at is null from homebase.households where id = hx),
    '116 einen weiteren Haushalt kann man nicht direkt umbenennen oder löschen (nur über die Funktionen)');
  begin
    update homebase.households set deleted_at = now(), updated_at = pg_temp.z('2100-01-03') where id = ha;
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

  update homebase.profiles set default_household_id = hx, updated_at = pg_temp.z('2100-01-01') where id = a;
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

  -- ---------------------------------------------------------------- Einladungen, Rollen, Verwaltung (0012)
  perform pg_temp.als(a);
  -- A ist nach 128 genau an der Grenze von 20 weiteren Haushalten: einen davon wieder löschen
  perform homebase.delete_household((select id from homebase.households where name = 'Haushalt 20' and deleted_at is null));
  hs := gen_random_uuid();
  perform homebase.create_household(hs, 'Familie Test');
  ls := gen_random_uuid();
  insert into homebase.shopping_lists (id, household_id, name) values (ls, hs, 'Gemeinsame Liste');
  select id into ma2 from homebase.household_members where household_id = hs and user_id = a;

  res := homebase.create_invitation(hs, 'member', 7, ' für B ');
  code1 := res ->> 'code';
  perform pg_temp.pruefe(code1 ~ '^[A-HJ-NP-Z2-9]{12}$'
      and (select label = 'für B' and role = 'member' and used_at is null
             and expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour'
           from homebase.household_invitations where id = (res ->> 'id')::uuid),
    '132 der Eigentümer legt eine Einladung an (12 Zeichen, 7 Tage gültig)');
  begin
    perform code_hash from homebase.household_invitations;
    raise exception 'FEHLER: 133 der Hash des Codes darf für niemanden lesbar sein';
  exception when insufficient_privilege then null;
  end;
  begin
    perform homebase.create_invitation(hs, 'member', 3, null);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'invalid_days', '134 nur 1, 7 oder 30 Tage Gültigkeit');
  begin
    perform homebase.create_invitation(hs, 'owner', 7, null);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'invalid_role', '135 niemand kann direkt als Eigentümer eingeladen werden');
  begin
    perform homebase.create_invitation(ha, 'member', 7, null);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'personal_household', '136 in den persönlichen Haushalt kann niemand eingeladen werden');

  perform pg_temp.als(b);
  perform pg_temp.pruefe(not exists (select 1 from homebase.household_invitations),
    '137 B sieht A''s Einladungen nicht');
  begin
    insert into homebase.household_invitations (household_id, role, code_hash, created_by, expires_at)
      values (hs, 'member', sha256('X'::bytea), b, now() + interval '1 day');
    raise exception 'FEHLER: 138 Einladungen dürfen nicht direkt angelegt werden';
  exception when insufficient_privilege then null;
  end;
  res := homebase.accept_invitation('ABCDEFGHJKMN', 'Bea');
  perform pg_temp.pruefe(res ->> 'error' = 'invalid_code' and not homebase_private.is_household_member(hs),
    '139 ein falscher Code wird abgelehnt');

  res := homebase.accept_invitation(lower(substr(code1, 1, 4) || '-' || substr(code1, 5, 4) || ' ' || substr(code1, 9)), '  Bea ');
  perform pg_temp.pruefe((res ->> 'household_id')::uuid = hs and res ->> 'household_name' = 'Familie Test'
      and (res ->> 'already_member')::boolean = false
      and homebase_private.can_write(hs) and not homebase_private.is_household_owner(hs)
      and (select display_name from homebase.household_members where household_id = hs and user_id = b) = 'Bea',
    '140 B nimmt die Einladung an (Kleinschreibung und Trennzeichen egal) und ist Mitglied mit Anzeigenamen');
  insert into homebase.shopping_lists (id, household_id, name) values (gen_random_uuid(), hs, 'Von B');
  perform pg_temp.pruefe(exists (select 1 from homebase.households where id = hs)
      and exists (select 1 from homebase.shopping_lists where id = ls),
    '141 B sieht den gemeinsamen Haushalt samt Inhalten und kann als Mitglied eintragen');
  perform pg_temp.pruefe(exists (select 1 from homebase.household_members where id = ma2)
      and not exists (select 1 from homebase.households where id = ha)
      and not exists (select 1 from homebase.profiles where id = a),
    '142 B sieht A''s Mitgliedschaft, aber weder A''s persönlichen Haushalt noch A''s Profil');
  res := homebase.accept_invitation(code1, 'Bea');
  perform pg_temp.pruefe((res ->> 'already_member')::boolean
      and (select count(*) from homebase.household_members where household_id = hs and user_id = b) = 1,
    '143 derselbe Link ein zweites Mal: nichts doppelt');
  select id into mbx from homebase.household_members where household_id = hs and user_id = b;

  begin
    perform homebase.create_invitation(hs, 'member', 7, null);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'not_owner', '145a ein Mitglied kann niemanden einladen');
  begin
    perform homebase.set_member_role(mbx, 'owner');
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'not_owner', '145b ein Mitglied kann sich nicht selbst befördern');
  begin
    perform homebase.remove_member(ma2);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'not_owner', '145c ein Mitglied kann niemanden entfernen');
  begin
    perform homebase.revoke_invitation((select id from homebase.household_invitations limit 1));
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'not_owner', '145d ein Mitglied kann keine Einladung zurückziehen');
  update homebase.household_members set role = 'owner', updated_at = pg_temp.z('2100-01-01') where id = mbx;
  perform pg_temp.pruefe(not homebase_private.is_household_owner(hs), '145e ein Mitglied kann seine Rolle nicht direkt ändern');

  perform pg_temp.als(a);
  perform pg_temp.pruefe((select used_by = b and used_at is not null from homebase.household_invitations
                           where id = (select id from homebase.household_invitations where label = 'für B')),
    '144 A sieht, dass B die Einladung benutzt hat');
  perform homebase.set_member_role(mbx, 'guest');

  perform pg_temp.als(b);
  perform pg_temp.pruefe(homebase_private.is_household_member(hs) and not homebase_private.can_write(hs)
      and exists (select 1 from homebase.shopping_lists where id = ls),
    '146a als Gast sieht B weiterhin alles');
  begin
    insert into homebase.shopping_lists (id, household_id, name) values (gen_random_uuid(), hs, 'Gast');
    raise exception 'FEHLER: 146b ein Gast darf nichts eintragen';
  exception when insufficient_privilege then null;
  end;
  update homebase.shopping_lists set name = 'vom Gast', updated_at = pg_temp.z('2100-01-01') where id = ls;
  perform pg_temp.pruefe((select name from homebase.shopping_lists where id = ls) = 'Gemeinsame Liste',
    '146c ein Gast kann nichts ändern');
  perform homebase.set_display_name(hs, ' Bea M. ');
  perform pg_temp.pruefe((select display_name from homebase.household_members where id = mbx) = 'Bea M.',
    '148a jeder kann seinen eigenen Anzeigenamen ändern');
  begin
    perform homebase.set_display_name(hs, repeat('x', 51));
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'invalid_name', '148b Anzeigename höchstens 50 Zeichen');

  perform pg_temp.als(a);
  begin
    perform homebase.set_member_role(ma2, 'member');
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'last_owner', '147a der letzte Eigentümer kann sich nicht herabstufen');
  begin
    perform homebase.leave_household(hs);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'last_owner', '147b der letzte Eigentümer kann nicht austreten, solange andere da sind');
  begin
    perform homebase.remove_member(ma2);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'is_self', '147c sich selbst entfernt man nicht, man tritt aus');
  begin
    perform homebase.leave_household(ha);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'personal_household', '147d aus dem persönlichen Haushalt tritt man nicht aus');

  perform pg_temp.als(b);
  perform homebase.leave_household(hs);
  perform pg_temp.pruefe(not homebase_private.is_household_member(hs)
      and not exists (select 1 from homebase.households where id = hs)
      and not exists (select 1 from homebase.shopping_lists where id = ls)
      and exists (select 1 from homebase.household_members where id = mbx and deleted_at is not null),
    '149 nach dem Austreten sieht B nichts mehr außer der eigenen beendeten Mitgliedschaft');
  res := homebase.accept_invitation(code1, 'Bea');
  perform pg_temp.pruefe(res ->> 'error' = 'invitation_used' and not homebase_private.is_household_member(hs),
    '150 mit dem alten Code kommt B nicht wieder hinein');

  perform pg_temp.als(a);
  res := homebase.create_invitation(hs, 'guest', 1, null);
  code2 := res ->> 'code';
  perform homebase.revoke_invitation((res ->> 'id')::uuid);
  perform pg_temp.als(b);
  res := homebase.accept_invitation(code2, 'Bea');
  perform pg_temp.pruefe(res ->> 'error' = 'invalid_code', '151 eine zurückgezogene Einladung gilt nicht mehr');

  perform pg_temp.als(a);
  res := homebase.create_invitation(hs, 'member', 1, null);
  code2 := res ->> 'code';
  execute 'reset role';
  update homebase.household_invitations set expires_at = now() - interval '1 minute' where id = (res ->> 'id')::uuid;
  perform pg_temp.als(b);
  res := homebase.accept_invitation(code2, 'Bea');
  perform pg_temp.pruefe(res ->> 'error' = 'invitation_expired', '152 eine abgelaufene Einladung gilt nicht mehr');

  -- Fehlversuche: B hat schon einen (139), vier weitere, danach gilt auch ein richtiger Code nicht
  perform pg_temp.als(a);
  code3 := homebase.create_invitation(hs, 'member', 7, null) ->> 'code';
  perform pg_temp.als(b);
  for i in 1..4 loop
    perform homebase.accept_invitation('ZZZZZZZZZZZ' || i, 'Bea');
  end loop;
  res := homebase.accept_invitation(code3, 'Bea');
  perform pg_temp.pruefe(res ->> 'error' = 'too_many_attempts' and not homebase_private.is_household_member(hs),
    '153 nach 5 Fehlversuchen in 15 Minuten ist erst einmal Schluss');
  begin
    perform 1 from homebase_private.invitation_attempts;
    raise exception 'FEHLER: 166 die Fehlversuche darf niemand lesen';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  delete from homebase_private.invitation_attempts where key = 'user:' || b::text;

  -- Neues Konto über die Serverfunktion (hier als service_role nachgestellt)
  perform pg_temp.als(a);
  begin
    perform homebase.check_invitation(code3, 'ip:' || repeat('a', 64));
    raise exception 'FEHLER: 154 angemeldete Nutzer dürfen die Funktionen der Serverfunktion nicht aufrufen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform homebase.join_with_invitation(code3, a, 'A', 'ip:' || repeat('a', 64));
    raise exception 'FEHLER: 154b angemeldete Nutzer dürfen sich nicht über die Serverfunktion eintragen';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
  k := 'ip:' || repeat('b', 64);
  res := homebase.check_invitation(code3, k);
  perform pg_temp.pruefe(res ->> 'household_name' = 'Familie Test', '155a die Serverfunktion prüft den Code');
  res := homebase.join_with_invitation(code3, c, 'Carla', k);
  perform pg_temp.pruefe((res ->> 'household_id')::uuid = hs
      and exists (select 1 from homebase.household_members
                   where household_id = hs and user_id = c and role = 'member' and display_name = 'Carla'
                     and deleted_at is null),
    '155b das neue Konto C ist danach Mitglied');
  select id into mcx from homebase.household_members where household_id = hs and user_id = c;
  begin
    perform homebase.join_with_invitation(code3, gen_random_uuid(), 'X', k);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'invalid_user', '156 nur gerade angelegte, vorhandene Konten');
  begin
    perform homebase.check_invitation(code3, 'irgendwas');
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'invalid_key', '157 der Schlüssel für die Fehlversuche muss ein IP-Hash sein');
  for i in 1..9 loop
    perform homebase.check_invitation(code3, k);
  end loop;
  res := homebase.check_invitation(code3, k);
  perform pg_temp.pruefe(res ->> 'error' = 'too_many_attempts', '158 höchstens 10 Versuche je Stunde und IP über die Serverfunktion');
  execute 'reset role';
  delete from homebase_private.invitation_attempts where key = k;

  -- zweiter Eigentümer, herabstufen, entfernen
  perform pg_temp.als(a);
  perform homebase.set_member_role(mcx, 'owner');
  perform pg_temp.als(c);
  perform homebase.set_member_role(ma2, 'member');
  perform pg_temp.als(a);
  begin
    perform homebase.create_invitation(hs, 'member', 7, null);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'not_owner', '159 mit zwei Eigentümern darf einer den anderen herabstufen; danach lädt A nicht mehr ein');
  perform pg_temp.als(c);
  perform homebase.set_member_role(ma2, 'owner');
  perform pg_temp.als(a);
  perform homebase.remove_member(mcx);
  perform pg_temp.als(c);
  perform pg_temp.pruefe(not homebase_private.is_household_member(hs)
      and not exists (select 1 from homebase.households where id = hs)
      and exists (select 1 from homebase.household_members where id = mcx and deleted_at is not null),
    '160 nach dem Entfernen hat C keinen Zugriff mehr');

  -- Lücke aus 0003: feste Mitgliedschafts-ID nur im persönlichen Haushalt
  hz := gen_random_uuid();
  perform homebase.create_household(hz, 'C eigener');
  begin
    insert into homebase.household_members (id, household_id, user_id, role, created_by)
      values (homebase_private.personal_membership_id(), hz, c, 'owner', c);
    raise exception 'FEHLER: 161 die feste Mitgliedschafts-ID darf nur im persönlichen Haushalt angelegt werden';
  exception when insufficient_privilege then null;
  end;

  -- höchstens 20 offene Einladungen je Haushalt
  perform pg_temp.als(a);
  msg := 'ok';
  for i in 1..21 loop
    begin
      perform homebase.create_invitation(hs, 'guest', 1, null);
    exception when others then msg := sqlerrm; exit;
    end;
  end loop;
  perform pg_temp.pruefe(msg = 'too_many_invitations', '162 höchstens 20 offene Einladungen je Haushalt');

  -- ---------------------------------------------------------------- Realtime-Signale (0013)
  -- Die Tagesablagen von realtime.messages legt der Realtime-Dienst an (nicht änderbar von hier). Deshalb
  -- ersetzt der Test die Sende-Funktion in dieser (zurückgenommenen) Transaktion durch einen Mitschreiber
  -- und prüft so, WAS die Trigger senden. Dass es ankommt, prüft der Browser-Test.
  execute 'reset role';
  create temp table signale (topic text, payload jsonb) on commit drop;
  grant all on signale to authenticated, service_role;
  create or replace function homebase_private.send_household_signal(p_household_id uuid, p_table text)
  returns void language plpgsql security definer set search_path = '' as $f$
  begin
    insert into pg_temp.signale values ('homebase:household:' || p_household_id::text,
      jsonb_build_object('t', p_table, 's', auth.jwt() ->> 'session_id'));
  end $f$;

  -- C legt einen eigenen Haushalt hr an (A ist an der Grenze von 20); B ist dort nie Mitglied,
  -- C wurde aus hs entfernt (160).
  perform pg_temp.als(c);
  hr := gen_random_uuid();
  perform homebase.create_household(hr, 'Realtime-Test');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale where topic = 'homebase:household:' || hr
                           and payload ->> 't' = 'households') >= 1
      and (select count(*) from signale where topic = 'homebase:household:' || hr
                           and payload ->> 't' = 'household_members') >= 1,
    '167a neuer Haushalt sendet Signale für Haushalt und Mitgliedschaft');

  -- Ein Befehl mit drei Zeilen ergibt genau EIN Signal, mit Tabellenname und Sitzung, ohne Zeilendaten
  delete from signale;
  perform set_config('request.jwt.claims',
    json_build_object('sub', c, 'role', 'authenticated', 'session_id', '11111111-2222-4333-8444-555555555555')::text, true);
  perform set_config('role', 'authenticated', true);
  insert into homebase.shopping_lists (id, household_id, name)
    values (gen_random_uuid(), hr, 'RT 1'), (gen_random_uuid(), hr, 'RT 2'), (gen_random_uuid(), hr, 'RT 3');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 1
      and (select topic = 'homebase:household:' || hr and payload ->> 't' = 'shopping_lists' from signale),
    '167 drei neue Listen in einem Befehl ergeben genau ein Signal');
  perform pg_temp.pruefe((select payload = jsonb_build_object('t', 'shopping_lists',
                                   's', '11111111-2222-4333-8444-555555555555') from signale),
    '168 Signal enthält nur Tabelle und Sitzung (keine Zeilendaten)');

  -- Ändern (auch Soft Delete) sendet ebenfalls; ein Befehl über zwei Haushalte ergibt zwei Signale
  delete from signale;
  perform pg_temp.als(c);
  update homebase.shopping_lists set deleted_at = now(), updated_at = pg_temp.z('2100-05-01') where household_id = hr;
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale where payload ->> 't' = 'shopping_lists') = 1,
    '169 Ändern und Löschen (deleted_at) senden ebenfalls genau ein Signal');
  delete from signale;
  update homebase.shopping_lists set updated_at = pg_temp.z('2100-05-03') where household_id in (hr, hs);
  perform pg_temp.pruefe((select count(*) from signale) = 2 and (select count(distinct topic) from signale) = 2,
    '170 ein Befehl über zwei Haushalte: je Haushalt ein Signal, jedes nur an seinen Haushalt');

  -- Mitglieder ändern sendet ebenfalls (eigener Name in hs)
  delete from signale;
  perform pg_temp.als(a);
  perform homebase.set_display_name(hs, 'Anna RT');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale where topic = 'homebase:household:' || hs
                           and payload ->> 't' = 'household_members') = 1,
    '171 eine Änderung an den Mitgliedern sendet ein Signal an den Haushalt');

  -- Empfangen: Regel auf realtime.messages, nur aktive Mitglieder, nur „homebase:household:<uuid>“
  perform pg_temp.pruefe(exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages'
        and cmd = 'SELECT' and roles = '{authenticated}' and qual like '%can_listen%')
      and not exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages'
        and policyname like 'homebase%' and cmd <> 'SELECT' and permissive = 'PERMISSIVE'),
    '172 nur eine Leseregel für angemeldete Nutzer, keine Regel zum Senden');
  perform pg_temp.als(c);
  perform pg_temp.pruefe(homebase_private.can_listen('homebase:household:' || hr),
    '173 Mitglied C darf den Kanal seines Haushalts hören');
  perform pg_temp.pruefe(not homebase_private.can_listen('homebase:household:' || hs),
    '174 entferntes Mitglied C hört den Kanal nicht mehr');
  perform pg_temp.pruefe(not homebase_private.can_listen('homebase:household:kein-uuid')
      and not homebase_private.can_listen('household:' || hr)
      and not homebase_private.can_listen(null)
      and not homebase_private.can_listen('homebase:household:' || upper(hr::text)),
    '175 unsinnige oder fremde Kanalnamen werden abgelehnt');
  perform pg_temp.als(b);
  perform pg_temp.pruefe(not homebase_private.can_listen('homebase:household:' || hr),
    '176 fremdes Konto B darf C''s Kanal nicht hören');
  begin
    insert into realtime.messages (topic, extension, payload, event, private)
      values ('homebase:household:' || hr, 'broadcast', '{"t":"items"}', 'changed', true);
    raise exception 'FEHLER: 177 Clients dürfen keine Signale selbst senden';
  exception when insufficient_privilege or check_violation then null;  -- RLS oder (noch) keine Tagesablage
  end;
  begin
    perform homebase_private.send_household_signal(hr, 'items');
    raise exception 'FEHLER: 178 Clients dürfen die Sende-Funktion nicht aufrufen';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- ---------------------------------------------------------------- Absicherung der Kanäle (0014)
  -- Eine andere App im Projekt legt (nur in diesem zurückgenommenen Probelauf) weit offene Regeln an.
  -- Die zusätzlichen (restrictive) homebase-Regeln müssen trotzdem greifen; andere Kanäle bleiben frei.
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from pg_policies where schemaname = 'realtime' and tablename = 'messages'
                           and policyname like 'homebase%' and permissive = 'RESTRICTIVE') = 3,
    '180 drei zusätzliche Regeln schützen die homebase-Kanäle unabhängig von anderen Apps');
  create policy "test: fremde App liest alles" on realtime.messages for select to anon, authenticated using (true);
  create policy "test: fremde App sendet alles" on realtime.messages for insert to anon, authenticated with check (true);
  insert into realtime.messages (topic, extension, payload, event, private)
    values ('homebase:household:' || hr, 'broadcast', '{"t":"items"}', 'changed', true);
  perform pg_temp.als(b);
  perform set_config('realtime.topic', 'homebase:household:' || hr, true);
  select count(*) into n from realtime.messages where topic = 'homebase:household:' || hr;
  perform set_config('realtime.topic', 'andere-app:test', true);
  select n + count(*) into n from realtime.messages where topic = 'homebase:household:' || hr;
  perform pg_temp.pruefe(n = 0,
    '181 trotz offener Regel einer anderen App liest ein fremdes Konto keine homebase-Nachrichten (auch nicht über einen anderen Kanal)');
  perform pg_temp.als(c);
  perform set_config('realtime.topic', 'homebase:household:' || hr, true);
  select count(*) into n from realtime.messages where topic = 'homebase:household:' || hr;
  perform pg_temp.pruefe(n >= 1, '182 Mitglied C liest die Signale seines Haushalts weiterhin');
  begin
    insert into realtime.messages (topic, extension, payload, event, private)
      values ('homebase:household:' || hr, 'broadcast', '{}', 'changed', true);
    raise exception 'FEHLER: 183 trotz offener Regel darf niemand über die API in homebase-Kanäle senden';
  exception when insufficient_privilege then null;
  end;
  perform set_config('realtime.topic', 'andere-app:test', true);
  begin
    insert into realtime.messages (topic, extension, payload, event, private)
      values ('homebase:household:' || hr, 'broadcast', '{}', 'changed', true);
    raise exception 'FEHLER: 183b auch über einen anderen Kanalnamen kein Senden in homebase-Kanäle';
  exception when insufficient_privilege then null;
  end;
  insert into realtime.messages (topic, extension, payload, event, private)
    values ('andere-app:test', 'broadcast', '{}', 'x', true);
  select count(*) into n from realtime.messages where topic = 'andere-app:test';
  perform pg_temp.pruefe(n >= 1, '184 andere Apps bleiben unberührt (ihre eigenen Regeln gelten weiter)');
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
  perform set_config('realtime.topic', 'homebase:household:' || hr, true);
  select count(*) into n from realtime.messages where topic = 'homebase:household:' || hr;
  perform pg_temp.pruefe(n = 0, '185 ohne Anmeldung keine homebase-Nachrichten, auch bei offener Regel');
  execute 'reset role';
  drop policy "test: fremde App liest alles" on realtime.messages;
  drop policy "test: fremde App sendet alles" on realtime.messages;

  -- ================================================================ 0015: Konto löschen (D löscht, E bleibt)
  perform pg_temp.als(d);
  hd := homebase_private.personal_household_id();
  insert into homebase.households (id, name) values (hd, 'Haushalt D');
  insert into homebase.household_members (id, household_id, user_id, role)
    values (homebase_private.personal_membership_id(), hd, d, 'owner');
  insert into homebase.profiles (id, display_name, default_household_id) values (d, 'Dora', hd);
  -- Persönlicher Haushalt mit Verweisen untereinander: muss als Ganzes verschwinden können
  insert into homebase.shopping_lists (id, household_id, name) values (gen_random_uuid(), hd, 'Privat D');
  insert into homebase.items (id, household_id, name, name_key)
    values (extensions.uuid_generate_v5(ns, hd::text || ':item:tee'), hd, 'Tee', 'tee');
  insert into homebase.shopping_list_entries (id, household_id, list_id, item_id)
    select gen_random_uuid(), hd, l.id, extensions.uuid_generate_v5(ns, hd::text || ':item:tee')
      from homebase.shopping_lists l where l.household_id = hd;
  insert into homebase.storage_locations (id, household_id, name) values (gen_random_uuid(), hd, 'Regal');
  insert into homebase.pantry_stock (id, household_id, item_id, location_id)
    select gen_random_uuid(), hd, extensions.uuid_generate_v5(ns, hd::text || ':item:tee'), o.id
      from homebase.storage_locations o where o.household_id = hd;
  -- umbenannter Artikel (Umzug, 0005): Verweis wird erst am Ende der Transaktion geprüft
  insert into homebase.items (id, household_id, name, name_key)
    values (extensions.uuid_generate_v5(ns, hd::text || ':item:the'), hd, 'The', 'the');
  update homebase.items set merged_into = extensions.uuid_generate_v5(ns, hd::text || ':item:tee'), merged_at = now(),
         deleted_at = now(), updated_at = pg_temp.z('2100-05-01')
   where id = extensions.uuid_generate_v5(ns, hd::text || ':item:the');

  perform homebase.create_household(hg, 'Gemeinsam 7e');
  perform homebase.create_household(hq, 'Allein 7e');
  perform homebase.create_household(hu, 'Früher geteilt 7e');
  perform homebase.create_household(hw, 'Schon gelöscht 7e');
  insert into homebase.shopping_lists (id, household_id, name)
    values (lg, hg, 'Gemeinsame Liste'), (gen_random_uuid(), hq, 'Nur D'), (gen_random_uuid(), hu, 'Rest');
  ig := extensions.uuid_generate_v5(ns, hg::text || ':item:kaffee');
  insert into homebase.items (id, household_id, name, name_key) values (ig, hg, 'Kaffee', 'kaffee');
  insert into homebase.shopping_list_entries (id, household_id, list_id, item_id, checked_at, checked_by)
    values (eg, hg, lg, ig, now(), d);
  insert into storage.objects (bucket_id, name) values
    ('homebase-files', hd::text || '/einkauf/' || gen_random_uuid()::text || '.webp'),
    ('homebase-files', hg::text || '/einkauf/' || gen_random_uuid()::text || '.webp');
  code1 := homebase.create_invitation(hg, 'member', 7, 'für E') ->> 'code';
  code2 := homebase.create_invitation(hu, 'member', 7, null) ->> 'code';
  perform homebase.create_invitation(hg, 'member', 7, 'noch offen');

  perform pg_temp.als(e);
  perform homebase.accept_invitation(code1, 'Eva');
  perform homebase.accept_invitation(code2, 'Eva');
  insert into homebase.tasks (id, household_id, title, visibility) values (tu, hu, 'Privat E in hu', 'private');
  perform pg_temp.pruefe(exists (select 1 from homebase.tasks where id = tu), '201a E sieht die eigene private Aufgabe');
  insert into homebase.notes (id, household_id, title, visibility) values (nu, hu, 'Privat E in hu', 'private');
  perform pg_temp.pruefe(exists (select 1 from homebase.notes where id = nu), '245a E sieht die eigene private Notiz');
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, visibility)
    values (zu, hu, 'Privat E in hu', '2027-01-01', '2027-01-01', 'private');
  perform pg_temp.pruefe(exists (select 1 from homebase.calendar_events where id = zu), '303a E sieht den eigenen privaten Termin');
  insert into homebase.finance_entries (id, household_id, kind, title, steps) values (yu, hu, 'income', 'Privat E in hu', st);
  perform pg_temp.pruefe(exists (select 1 from homebase.finance_entries where id = yu), '323a E sieht den eigenen privaten Finanzeintrag');
  wu := hu::text || '/privat/' || e::text || '/' || gen_random_uuid()::text || '.webp';
  insert into storage.objects (bucket_id, name) values ('homebase-files', wu);
  perform pg_temp.pruefe(exists (select 1 from storage.objects where name = wu), '264a E sieht das eigene private Foto');
  perform pg_temp.als(d);
  code2 := homebase.create_invitation(hw, 'member', 7, null) ->> 'code';
  perform pg_temp.als(e);
  perform homebase.accept_invitation(code2, 'Eva');
  perform pg_temp.als(d);
  perform homebase.delete_household(hw);
  perform homebase.remove_member((select id from homebase.household_members where household_id = hu and user_id = e));
  select id into me1 from homebase.household_members where household_id = hg and user_id = e;

  -- ================================================================ 0016: Aufgaben (D Eigentümer, E Mitglied in hg)
  select id into md1 from homebase.household_members where household_id = hg and user_id = d;
  perform pg_temp.als(e);
  perform pg_temp.pruefe(not exists (select 1 from homebase.tasks where id = tu),
    '201 nach dem Entfernen aus dem Haushalt sieht E dort auch die eigene private Aufgabe nicht mehr');
  perform pg_temp.pruefe(not exists (select 1 from homebase.notes where id = nu),
    '245 und auch die eigene private Notiz nicht mehr');
  perform pg_temp.pruefe(not exists (select 1 from storage.objects where name = wu),
    '264 und auch das eigene private Notizfoto nicht mehr');
  perform pg_temp.pruefe(not exists (select 1 from homebase.calendar_events where id = zu),
    '303b und auch den eigenen privaten Termin nicht mehr');
  perform pg_temp.pruefe(not exists (select 1 from homebase.finance_entries),
    '323b und auch keine Finanzen mehr');

  -- Signale: gemeinsam eines, privat keines
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.tasks (id, household_id, title, due_on, recurrence, assigned_to)
    values (tg, hg, 'Müll', '2026-12-29', 'FREQ=WEEKLY;BYDAY=TU', me1);
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 1
      and (select topic = 'homebase:household:' || hg and payload ->> 't' = 'tasks' from signale),
    '202 eine gemeinsame Aufgabe sendet genau ein Signal');
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.tasks (id, household_id, title, visibility)
    values (tp, hg, 'Geschenk für E', 'private'), (ts, hg, 'Erst privat', 'private');
  insert into homebase.task_completions (id, household_id, task_id, completed_at, completed_by)
    values (cp, hg, tp, now(), md1), (cs, hg, ts, now(), md1);
  update homebase.tasks set notes = 'geheim', updated_at = pg_temp.z('2100-01-01') where id = tp;
  update homebase.task_completions set updated_at = pg_temp.z('2100-01-01') where id = cp;
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 0,
    '203 private Aufgaben und ihre Erledigt-Einträge senden kein Signal');

  -- E: gemeinsam ja, privat nein (auch nicht über Umwege)
  perform pg_temp.als(e);
  perform pg_temp.pruefe((select created_by = d and assigned_to = me1 from homebase.tasks where id = tg),
    '204 E sieht die gemeinsame Aufgabe und die eigene Zuständigkeit');
  perform pg_temp.pruefe(not exists (select 1 from homebase.tasks where id in (tp, ts))
      and not exists (select 1 from homebase.task_completions where id in (cp, cs)),
    '205 privat bleibt privat: E sieht weder D''s private Aufgaben noch ihre Historie');
  update homebase.tasks set title = 'gekapert', updated_at = pg_temp.z('2100-02-01') where id = tp;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '206a E kann D''s private Aufgabe nicht ändern');
  update homebase.task_completions set deleted_at = now(), updated_at = pg_temp.z('2100-02-01') where id = cp;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '206b E kann D''s private Historie nicht ändern');
  begin
    insert into homebase.tasks (id, household_id, title, updated_at) values (tp, hg, 'gekapert', pg_temp.z('2100-02-01'))
      on conflict (id) do update set title = excluded.title, visibility = excluded.visibility, updated_at = excluded.updated_at;
    raise exception 'FEHLER: 206c E darf D''s private Aufgabe nicht per Upsert übernehmen';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into homebase.task_completions (id, household_id, task_id, completed_at, completed_by)
      values (gen_random_uuid(), hg, tp, now(), me1);
    raise exception 'FEHLER: 206d E darf D''s private Aufgabe nicht als erledigt eintragen';
  exception when insufficient_privilege then null;
  end;

  update homebase.tasks set title = 'Müll rausbringen', updated_at = pg_temp.z('2100-01-01') where id = tg;
  perform pg_temp.pruefe((select title = 'Müll rausbringen' and created_by = d from homebase.tasks where id = tg),
    '207a E darf die gemeinsame Aufgabe ändern');
  -- Gemeinsam → privat (Gerät mit altem Stand, Upsert wie in der App): Privat Gemeintes wird nie für alle sichtbar
  perform pg_temp.als(d);
  insert into homebase.tasks (id, household_id, title, notes, visibility, deleted_at, updated_at)
    values (tg, hg, 'geheimer Titel', 'geheime Notiz', 'private', now(), pg_temp.z('2100-01-02'))
    on conflict (id) do update set title = excluded.title, notes = excluded.notes, visibility = excluded.visibility,
      deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select title = 'Müll rausbringen' and notes is null and visibility = 'household'
                                      and deleted_at is null and assigned_to = me1 from homebase.tasks where id = tg),
    '207b eine gemeinsame Aufgabe wird nicht privat; der privat gemeinte Inhalt wird verworfen, der Upload hängt nicht');
  perform pg_temp.als(e);

  -- Erledigen: gleiche ID von zwei Geräten = eine Zeile, die neuere Fassung gewinnt
  insert into homebase.task_completions (id, household_id, task_id, due_on, completed_at, completed_by, updated_at)
    values (cg, hg, tg, '2026-12-29', '2026-12-29 10:00+00', me1, pg_temp.z('2100-01-01'));
  perform pg_temp.als(d);
  insert into homebase.task_completions (id, household_id, task_id, due_on, completed_at, completed_by, updated_at)
    values (cg, hg, tg, '2027-01-05', '2026-12-29 11:00+00', md1, pg_temp.z('2100-01-02'))
    on conflict (id) do update set task_id = ts, due_on = excluded.due_on, completed_at = excluded.completed_at,
      completed_by = excluded.completed_by, updated_at = excluded.updated_at;
  perform pg_temp.pruefe((select count(*) from homebase.task_completions where task_id = tg) = 1
      and (select completed_by = md1 and created_by = e and due_on = '2026-12-29' from homebase.task_completions where id = cg),
    '208 doppelt abgehakt ergibt eine Zeile; Aufgabe, Fälligkeit und Ersteller stehen fest');

  update homebase.task_completions set completed_by = me1, updated_at = pg_temp.z('2100-01-01') where id = cg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and (select completed_by = md1 from homebase.task_completions where id = cg),
    '208b eine ältere Fassung wird verworfen');
  perform pg_temp.als(e);
  update homebase.task_completions set deleted_at = now(), updated_at = pg_temp.z('2100-01-03') where id = cg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1, '208c wieder öffnen darf jedes Mitglied, auch wenn jemand anderes abgehakt hat');
  update homebase.task_completions set deleted_at = null, updated_at = pg_temp.z('2100-01-04') where id = cg;
  perform pg_temp.als(d);

  -- Privat → gemeinsam: Historie bekommt einen neuen Server-Stempel und ein Signal
  select server_updated_at into t1 from homebase.task_completions where id = cs;
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.tasks (id, household_id, title, visibility, updated_at) values (ts, hg, 'Erst privat', 'household', pg_temp.z('2100-01-01'))
    on conflict (id) do update set title = excluded.title, visibility = excluded.visibility, updated_at = excluded.updated_at;
  perform pg_temp.pruefe((select server_updated_at from homebase.task_completions where id = cs) > t1,
    '209a wird eine private Aufgabe gemeinsam, wird ihre Historie für die anderen neu gestempelt');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale where payload ->> 't' = 'tasks') = 1
      and (select count(*) from signale where payload ->> 't' = 'task_completions') = 1,
    '209b und beide Tabellen senden ein Signal');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(exists (select 1 from homebase.tasks where id = ts)
      and exists (select 1 from homebase.task_completions where id = cs), '209c E sieht jetzt Aufgabe und Historie');
  insert into homebase.tasks (id, household_id, title, visibility) values (te, hg, 'Privat E', 'private');

  -- Auch der Eigentümer sieht Privates der anderen nicht
  perform pg_temp.als(d);
  perform pg_temp.pruefe(not exists (select 1 from homebase.tasks where id = te),
    '210 auch der Eigentümer sieht private Aufgaben anderer nicht');

  -- Privat stellen (Zeile mit Markierung löschen): taucht nie wieder gemeinsam auf
  insert into homebase.tasks (id, household_id, title) values (tm, hg, 'Überraschung');
  perform pg_temp.als(e);
  update homebase.tasks set notes = 'E war schneller', updated_at = pg_temp.z('2100-02-01') where id = tm;
  perform pg_temp.als(d);
  insert into homebase.tasks (id, household_id, title, notes, moved_to_private, deleted_at, updated_at)
    values (tm, hg, 'geheimer Titel', 'geheime Notiz', true, now(), pg_temp.z('2100-01-01'))
    on conflict (id) do update set title = excluded.title, notes = excluded.notes, visibility = excluded.visibility,
      moved_to_private = excluded.moved_to_private, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select moved_to_private and deleted_at is not null and title = 'Überraschung'
                                      and notes = 'E war schneller' and updated_at = pg_temp.z('2100-02-01') from homebase.tasks where id = tm),
    '221a privat stellen gewinnt auch gegen eine neuere Änderung; der private Inhalt landet nicht in der alten Zeile');
  perform pg_temp.als(e);
  insert into homebase.tasks (id, household_id, title, moved_to_private, deleted_at, updated_at)
    values (tm, hg, 'offline von E geändert', false, null, pg_temp.z('2100-03-01'))
    on conflict (id) do update set title = excluded.title, visibility = excluded.visibility,
      moved_to_private = excluded.moved_to_private, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select moved_to_private and deleted_at is not null and title = 'Überraschung'
                                      and updated_at = pg_temp.z('2100-03-01') from homebase.tasks where id = tm),
    '221b eine spätere Offline-Änderung von E holt die Aufgabe nicht zurück, und E''s Upload hängt nicht');
  update homebase.tasks set title = 'zu alt', deleted_at = null, moved_to_private = false, updated_at = pg_temp.z('2100-02-15') where id = tm;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and (select deleted_at is not null and title = 'Überraschung' from homebase.tasks where id = tm),
    '221c auch eine ältere Fassung holt sie nicht zurück');
  -- Privat stellen darf nur, wer die Aufgabe angelegt hat: E versucht es bei D's Aufgabe (Upsert und direkt)
  insert into homebase.tasks (id, household_id, title, moved_to_private, deleted_at, updated_at)
    values (ts, hg, 'von E weggenommen', true, now(), pg_temp.z('2100-01-05'))
    on conflict (id) do update set title = excluded.title, visibility = excluded.visibility,
      moved_to_private = excluded.moved_to_private, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select not moved_to_private and deleted_at is null and visibility = 'household'
                                      and title = 'Erst privat' and created_by = d from homebase.tasks where id = ts),
    '225a E kann D''s gemeinsame Aufgabe nicht privat stellen: sie bleibt unverändert, der Upload hängt nicht');
  update homebase.tasks set moved_to_private = true, deleted_at = now(), created_by = e, updated_at = pg_temp.z('2100-01-06') where id = ts;
  perform pg_temp.pruefe((select not moved_to_private and deleted_at is null and created_by = d from homebase.tasks where id = ts),
    '225b auch nicht, wenn E sich dabei selbst als Ersteller einträgt');
  perform pg_temp.als(d);
  insert into homebase.tasks (id, household_id, title, notes, due_on, assigned_to, moved_to_private, deleted_at)
    values (tn, hg, 'geheimer Titel', 'geheime Notiz', '2026-12-24', me1, true, null);
  perform pg_temp.pruefe((select title = '–' and notes is null and due_on is null and assigned_to is null and deleted_at is not null
                            from homebase.tasks where id = tn),
    '222 nie gemeinsam gewesen: von der Aufgabe bleibt für die anderen kein Inhalt');
  insert into homebase.tasks (id, household_id, title, visibility) values (tv, hg, 'Nur D', 'private');
  insert into homebase.tasks (id, household_id, title, notes, moved_to_private, deleted_at, updated_at)
    values (tv, hg, 'geheimer Titel', 'geheime Notiz', true, now(), pg_temp.z('2100-01-01'))
    on conflict (id) do update set title = excluded.title, notes = excluded.notes, visibility = excluded.visibility,
      moved_to_private = excluded.moved_to_private, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  perform pg_temp.pruefe((select visibility = 'private' and deleted_at is not null and title = 'Nur D' and notes is null
                            from homebase.tasks where id = tv), '224a offline gemeinsam und wieder privat: die Zeile bleibt privat');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(not exists (select 1 from homebase.tasks where id = tv), '224b und E bekommt sie nie zu sehen');
  perform pg_temp.als(d);
  update homebase.tasks set deleted_at = now(), updated_at = pg_temp.z('2100-04-01') where id = ts;
  update homebase.tasks set deleted_at = null, updated_at = pg_temp.z('2100-04-02') where id = ts;
  perform pg_temp.pruefe((select deleted_at is null from homebase.tasks where id = ts),
    '223 normales Löschen lässt sich weiterhin rückgängig machen');

  -- E als Gast: gemeinsame Aufgaben nur lesen
  perform homebase.set_member_role(me1, 'guest');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(exists (select 1 from homebase.tasks where id = tg)
      and exists (select 1 from homebase.task_completions where id = cg)
      and not exists (select 1 from homebase.tasks where id = tp), '211a ein Gast sieht nur gemeinsame Aufgaben');
  update homebase.tasks set title = 'vom Gast', updated_at = pg_temp.z('2100-03-01') where id in (tg, te);
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '211b ein Gast kann keine Aufgabe ändern');
  update homebase.task_completions set deleted_at = now(), updated_at = pg_temp.z('2100-03-01') where id = cg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '211c ein Gast kann nichts wieder öffnen');
  begin
    insert into homebase.tasks (id, household_id, title) values (gen_random_uuid(), hg, 'Gast');
    raise exception 'FEHLER: 211d ein Gast darf keine Aufgabe anlegen';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into homebase.task_completions (id, household_id, task_id, completed_at, completed_by)
      values (gen_random_uuid(), hg, tg, now(), me1);
    raise exception 'FEHLER: 211e ein Gast darf nichts abhaken';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.als(d);
  perform homebase.set_member_role(me1, 'member');

  -- Verweise bleiben im Haushalt
  begin
    insert into homebase.tasks (id, household_id, title, assigned_to) values (gen_random_uuid(), hg, 'x', ma2);
    raise exception 'FEHLER: 212a zuständig kann nur ein Mitglied desselben Haushalts sein';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into homebase.task_completions (id, household_id, task_id, completed_at, completed_by)
      values (gen_random_uuid(), hg, tg, now(), ma2);
    raise exception 'FEHLER: 212b erledigt haben kann nur ein Mitglied desselben Haushalts';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into homebase.task_completions (id, household_id, task_id, completed_at, completed_by)
      select gen_random_uuid(), hq, tg, now(), m.id from homebase.household_members m where m.household_id = hq and m.user_id = d;
    raise exception 'FEHLER: 212c ein Erledigt-Eintrag gehört in den Haushalt seiner Aufgabe';
  exception when foreign_key_violation then null;
  end;

  -- Haushalt hq verschwindet später mit D's Konto: Zuständigkeit und Historie dürfen das nicht blockieren
  insert into homebase.tasks (id, household_id, title, assigned_to)
    select gen_random_uuid(), hq, 'Allein', m.id from homebase.household_members m where m.household_id = hq and m.user_id = d;
  insert into homebase.task_completions (id, household_id, task_id, completed_at, completed_by)
    select gen_random_uuid(), hq, t.id, now(), t.assigned_to from homebase.tasks t where t.household_id = hq;

  -- Unsinnige Werte
  begin
    insert into homebase.tasks (id, household_id, title, recurrence) values (gen_random_uuid(), hg, 'x', 'FREQ=DAILY');
    raise exception 'FEHLER: 213a Wiederholung braucht ein Datum';
  exception when check_violation then null;
  end;
  begin
    insert into homebase.tasks (id, household_id, title, due_time) values (gen_random_uuid(), hg, 'x', '18:00');
    raise exception 'FEHLER: 213b Uhrzeit braucht ein Datum';
  exception when check_violation then null;
  end;
  begin
    insert into homebase.tasks (id, household_id, title, due_on, recurrence)
      values (gen_random_uuid(), hg, 'x', '2026-12-29', 'FREQ=MONTHLY;BYDAY=TU');
    raise exception 'FEHLER: 213c Wochentage gibt es nur bei wöchentlich';
  exception when check_violation then null;
  end;
  begin
    insert into homebase.tasks (id, household_id, title, visibility, assigned_to) values (gen_random_uuid(), hg, 'x', 'private', me1);
    raise exception 'FEHLER: 213d eine private Aufgabe hat keine zuständige Person';
  exception when check_violation then null;
  end;
  insert into homebase.tasks (id, household_id, title, due_on, due_time, recurrence)
    values (gen_random_uuid(), hg, 'Miete', '2027-01-31', '09:00', 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=31;UNTIL=20301231');

  -- ================================================================ 0017: Kategorien und Putzplan (D Eigentümer, E Mitglied)
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.task_categories (id, household_id, name, icon, color, cleaning_area)
    values (kg, hg, 'Bad', 'bath', 'blau', true);
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 1
      and (select topic = 'homebase:household:' || hg and payload ->> 't' = 'task_categories' from signale),
    '226 eine neue Kategorie sendet genau ein Signal an den Haushalt');

  perform pg_temp.als(e);
  update homebase.task_categories set name = 'Badezimmer', household_id = hu, created_by = e, updated_at = pg_temp.z('2100-01-02') where id = kg;
  perform pg_temp.pruefe((select name = 'Badezimmer' and household_id = hg and created_by = d and cleaning_area
                            from homebase.task_categories where id = kg),
    '227 jedes Mitglied darf umbenennen; Haushalt und Ersteller stehen fest');
  update homebase.task_categories set name = 'zu alt', updated_at = pg_temp.z('2100-01-01') where id = kg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and (select name = 'Badezimmer' from homebase.task_categories where id = kg),
    '228 eine ältere Fassung der Kategorie wird verworfen');
  insert into homebase.task_categories (id, household_id, name, updated_at) values (kg, hg, 'Bad', '2000-01-01')
    on conflict (id) do update set name = excluded.name, updated_at = excluded.updated_at;
  perform pg_temp.pruefe((select name = 'Badezimmer' and created_by = d from homebase.task_categories where id = kg),
    '228b legt ein neues Gerät dieselbe Vorlage noch einmal an, bleibt die Umbenennung');

  -- Private Aufgabe mit gemeinsamer Kategorie: kein Signal, für E unsichtbar
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.tasks (id, household_id, title, visibility, category_id) values (tk, hg, 'Privat mit Kategorie', 'private', kg);
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 0, '229a private Aufgabe mit Kategorie sendet kein Signal');
  perform pg_temp.als(d);
  perform pg_temp.pruefe((select category_id = kg from homebase.tasks where id = tk), '229b D sieht die eigene Aufgabe mit Kategorie');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(not exists (select 1 from homebase.tasks where category_id = kg),
    '229c E sieht über die Kategorie nicht, dass D dort etwas Privates hat');

  -- Gast: nur lesen
  perform pg_temp.als(d);
  perform homebase.set_member_role(me1, 'guest');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(exists (select 1 from homebase.task_categories where id = kg), '230a ein Gast sieht die Kategorien');
  update homebase.task_categories set name = 'vom Gast', updated_at = pg_temp.z('2100-02-01') where id = kg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '230b ein Gast kann keine Kategorie ändern');
  begin
    insert into homebase.task_categories (id, household_id, name) values (gen_random_uuid(), hg, 'Gast');
    raise exception 'FEHLER: 230c ein Gast darf keine Kategorie anlegen';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.als(d);
  perform homebase.set_member_role(me1, 'member');

  -- Fremde sehen und schreiben nichts, Verweise bleiben im Haushalt
  perform pg_temp.als(b);
  perform pg_temp.pruefe(not exists (select 1 from homebase.task_categories where household_id = hg),
    '231a ein fremdes Konto sieht keine Kategorien');
  begin
    insert into homebase.task_categories (id, household_id, name) values (gen_random_uuid(), hg, 'fremd');
    raise exception 'FEHLER: 231b ein fremdes Konto darf hier keine Kategorie anlegen';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.als(a);
  insert into homebase.task_categories (id, household_id, name) values (kf, ha, 'Kategorie von A');
  perform pg_temp.als(d);
  begin
    insert into homebase.tasks (id, household_id, title, category_id) values (gen_random_uuid(), hg, 'x', kf);
    raise exception 'FEHLER: 232 die Kategorie einer Aufgabe muss aus demselben Haushalt sein';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into homebase.task_categories (id, household_id, name, color) values (gen_random_uuid(), hg, 'x', '#ff0000');
    raise exception 'FEHLER: 233a nur Farben aus der festen Auswahl';
  exception when check_violation then null;
  end;
  begin
    insert into homebase.task_categories (id, household_id, name) values (gen_random_uuid(), hg, '');
    raise exception 'FEHLER: 233b eine Kategorie braucht einen Namen';
  exception when check_violation then null;
  end;

  -- Reihum und „ab Erledigung“
  insert into homebase.tasks (id, household_id, title, due_on, recurrence, repeat_mode, category_id, assigned_to, rotation)
    values (tr, hg, 'Bad putzen', '2026-12-29', 'FREQ=WEEKLY', 'after_done', kg, me1, array[me1, ma2, md1, me1]);
  perform pg_temp.pruefe((select rotation = array[me1, md1] and repeat_mode = 'after_done' from homebase.tasks where id = tr),
    '234 reihum: Fremde und Doppelte fallen weg, die Reihenfolge bleibt');
  insert into homebase.tasks (id, household_id, title, due_on, recurrence, repeat_mode, rotation)
    values (tw, hg, 'Aufräumen', '2026-12-29', 'FREQ=WEEKLY', 'after_done', array[me1, ma2]);
  perform pg_temp.pruefe((select rotation is null and repeat_mode = 'after_done' from homebase.tasks where id = tw),
    '235 bleibt nur eine Person übrig, ist die Aufgabe nicht reihum');
  update homebase.tasks set rotation = array[md1, me1], updated_at = pg_temp.z('2100-01-01') where id = tw;
  update homebase.tasks set recurrence = 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,FR;UNTIL=20301231', updated_at = pg_temp.z('2100-01-02') where id = tw;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select repeat_mode = 'after_done' and recurrence = 'FREQ=WEEKLY;INTERVAL=2;UNTIL=20301231'
                                      and rotation = array[md1, me1] from homebase.tasks where id = tw),
    '236a ältere App hängt Wochentage an: „ab Erledigung“ bleibt, der Upload hängt nicht');
  update homebase.tasks set recurrence = 'FREQ=MONTHLY;BYMONTHDAY=31', updated_at = pg_temp.z('2100-01-02 01:00') where id = tw;
  perform pg_temp.pruefe((select repeat_mode = 'after_done' and recurrence = 'FREQ=MONTHLY' from homebase.tasks where id = tw),
    '236a2 ebenso beim Monatstag');
  -- Upsert ohne die neuen Spalten, wie ihn die App von 5a schickt
  insert into homebase.tasks (id, household_id, title, notes, due_on, recurrence, assigned_to, updated_at)
    values (tr, hg, 'Bad putzen', 'Notiz aus alter App', '2026-12-29', 'FREQ=WEEKLY;BYDAY=TU', me1, pg_temp.z('2100-01-01'))
    on conflict (id) do update set title = excluded.title, notes = excluded.notes, due_on = excluded.due_on,
      recurrence = excluded.recurrence, assigned_to = excluded.assigned_to, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select notes = 'Notiz aus alter App' and category_id = kg and repeat_mode = 'after_done'
                                      and recurrence = 'FREQ=WEEKLY' and rotation = array[me1, md1] from homebase.tasks where id = tr),
    '236d Notiz aus der älteren App: Kategorie, „ab Erledigung“ und „reihum“ bleiben erhalten');
  update homebase.tasks set recurrence = null, updated_at = pg_temp.z('2100-01-03') where id = tw;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select repeat_mode is null and rotation is null from homebase.tasks where id = tw),
    '236b ältere App stellt auf einmalig: „reihum“ fällt weg, der Upload hängt nicht');
  update homebase.tasks set recurrence = 'FREQ=WEEKLY', rotation = array[md1, me1], household_id = hq, updated_at = pg_temp.z('2100-01-04') where id = tw;
  perform pg_temp.pruefe((select rotation = array[md1, me1] and household_id = hg from homebase.tasks where id = tw),
    '236c geprüft wird gegen den echten Haushalt der Aufgabe, nicht gegen einen mitgeschickten');

  insert into homebase.tasks (id, household_id, title, visibility, due_on, recurrence, rotation)
    values (gen_random_uuid(), hg, 'Privat reihum', 'private', '2026-12-29', 'FREQ=WEEKLY', array[md1, me1]);
  perform pg_temp.pruefe((select rotation is null from homebase.tasks where household_id = hg and title = 'Privat reihum'),
    '237a private Aufgaben sind nie reihum');
  insert into homebase.tasks (id, household_id, title, due_on, recurrence, repeat_mode, category_id, rotation, moved_to_private, deleted_at)
    values ('17171717-0000-4000-8000-000000000237', hg, 'geheim', '2026-12-29', 'FREQ=WEEKLY', 'after_done', kg, array[md1, me1], true, now());
  perform pg_temp.pruefe((select title = '–' and category_id is null and rotation is null and repeat_mode is null
                            from homebase.tasks where id = '17171717-0000-4000-8000-000000000237'),
    '237b nie gemeinsam gewesen: auch Kategorie und Reihenfolge bleiben nicht zurück');
  begin
    insert into homebase.tasks (id, household_id, title, due_on, recurrence, repeat_mode)
      values (gen_random_uuid(), hg, 'x', '2026-12-29', 'FREQ=WEEKLY', 'irgendwas');
    raise exception 'FEHLER: 238 unbekannte Art der Wiederholung';
  exception when check_violation then null;
  end;

  insert into homebase.task_completions (id, household_id, task_id, due_on, completed_at, completed_by, assigned_to)
    values (cr, hg, tr, '2026-12-29', now(), md1, me1);
  perform pg_temp.pruefe((select completed_by = md1 and assigned_to = me1 from homebase.task_completions where id = cr),
    '239a der Verlauf merkt sich, wer dran war und wer es gemacht hat');
  begin
    insert into homebase.task_completions (id, household_id, task_id, due_on, completed_at, completed_by, assigned_to)
      values (gen_random_uuid(), hg, tr, '2027-01-05', now(), md1, ma2);
    raise exception 'FEHLER: 239b dran sein kann nur ein Mitglied desselben Haushalts';
  exception when foreign_key_violation then null;
  end;

  begin
    delete from homebase.task_categories where id = kg;
    raise exception 'FEHLER: 240 echtes Löschen von Kategorien muss verboten sein';
  exception when insufficient_privilege then null;
  end;
  update homebase.task_categories set deleted_at = now(), updated_at = pg_temp.z('2100-03-01') where id = kg;
  perform pg_temp.pruefe((select category_id = kg from homebase.tasks where id = tr),
    '241a gelöschte Kategorie: die Aufgabe bleibt unverändert');
  update homebase.tasks set notes = 'mit gelöschter Kategorie', updated_at = pg_temp.z('2100-03-01') where id = tr;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1, '241b und lässt sich weiter ändern');
  update homebase.task_categories set deleted_at = null, updated_at = pg_temp.z('2100-03-02') where id = kg;
  perform pg_temp.pruefe((select deleted_at is null from homebase.task_categories where id = kg), '241c Löschen lässt sich rückgängig machen');

  -- Haushalt hq verschwindet später mit D's Konto: Kategorie und Verweis dürfen das nicht blockieren
  insert into homebase.task_categories (id, household_id, name) values (kq, hq, 'Allein');
  insert into homebase.tasks (id, household_id, title, category_id) values (gen_random_uuid(), hq, 'Allein mit Kategorie', kq);

  -- ================================================================ 0018: Notizen (D Eigentümer, E Mitglied in hg)
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.notes (id, household_id, title, body_md, tags, pinned)
    values (ng, hg, 'WLAN', '- [ ] Router neu starten', array[' Technik ', 'technik', '', null, 'Wohnung'], true);
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 1
      and (select topic = 'homebase:household:' || hg and payload ->> 't' = 'notes' from signale),
    '246 eine gemeinsame Notiz sendet genau ein Signal');
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.notes (id, household_id, title, body_md, tags, visibility)
    values (np, hg, 'Geschenke', 'Buch für E', array['Geheim'], 'private'), (nw, hg, 'Erst privat', 'Entwurf', '{}', 'private');
  update homebase.notes set body_md = 'Schal für E', updated_at = pg_temp.z('2100-01-01') where id = np;
  get diagnostics n = row_count;
  execute 'reset role';
  perform pg_temp.pruefe(n = 1 and (select count(*) from signale) = 0, '247 private Notizen senden kein Signal');

  perform pg_temp.als(d);
  perform pg_temp.pruefe((select tags = array['Technik', 'Wohnung'] from homebase.notes where id = ng),
    '248a Tags werden aufgeräumt: keine leeren, keine doppelten, Reihenfolge bleibt');
  update homebase.notes set tags = (select array_agg('Tag ' || g || repeat('x', 40) order by g) from generate_series(1, 12) g),
         updated_at = pg_temp.z('2100-01-01') where id = ng;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select cardinality(tags) = 10 and tags[10] like 'Tag 10x%' and char_length(tags[10]) = 30
                                      from homebase.notes where id = ng),
    '248b zu viele und zu lange Tags werden gekürzt, der Upload hängt nicht');
  update homebase.notes set tags = null, updated_at = pg_temp.z('2100-01-01 01:00') where id = ng;
  perform pg_temp.pruefe((select tags = '{}' from homebase.notes where id = ng), '248c gar keine Tags ist eine leere Liste');

  -- E: gemeinsam lesen und ändern, privat weder sehen noch ändern
  perform pg_temp.als(e);
  perform pg_temp.pruefe((select created_by = d and pinned and body_md = '- [ ] Router neu starten' from homebase.notes where id = ng),
    '249 E sieht die gemeinsame Notiz');
  perform pg_temp.pruefe(not exists (select 1 from homebase.notes where id in (np, nw))
      and not exists (select 1 from homebase.notes where 'Geheim' = any (tags)),
    '250 privat bleibt privat: E sieht weder D''s private Notizen noch ihre Tags');
  update homebase.notes set body_md = 'gekapert', updated_at = pg_temp.z('2100-02-01') where id = np;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '251a E kann D''s private Notiz nicht ändern');
  begin
    insert into homebase.notes (id, household_id, title, updated_at) values (np, hg, 'gekapert', pg_temp.z('2100-02-01'))
      on conflict (id) do update set title = excluded.title, visibility = excluded.visibility, updated_at = excluded.updated_at;
    raise exception 'FEHLER: 251b E darf D''s private Notiz nicht per Upsert übernehmen';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into homebase.notes (id, household_id, title, created_by) values (gen_random_uuid(), hg, 'untergeschoben', d);
    raise exception 'FEHLER: 251c E darf keine Notiz im Namen von D anlegen';
  exception when insufficient_privilege then null;
  end;
  update homebase.notes set body_md = 'Netz: Gast', created_by = e, household_id = hu, updated_at = pg_temp.z('2100-01-02') where id = ng;
  perform pg_temp.pruefe((select body_md = 'Netz: Gast' and created_by = d and household_id = hg from homebase.notes where id = ng),
    '252a E darf die gemeinsame Notiz ändern; Haushalt und Ersteller stehen fest');
  update homebase.notes set body_md = 'zu alt', updated_at = pg_temp.z('2100-01-01') where id = ng;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and (select body_md = 'Netz: Gast' from homebase.notes where id = ng), '252b eine ältere Fassung wird verworfen');
  insert into homebase.notes (id, household_id, title, visibility) values (ne, hg, 'Privat E', 'private');

  perform pg_temp.als(d);
  perform pg_temp.pruefe(not exists (select 1 from homebase.notes where id = ne),
    '253 auch der Eigentümer sieht private Notizen anderer nicht');
  update homebase.notes set body_md = 'gekapert', updated_at = pg_temp.z('2100-02-01') where id = ne;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '253b und kann sie nicht ändern');
  -- Gemeinsam → privat direkt (Gerät mit altem Stand): Privat Gemeintes wird nie für alle sichtbar
  insert into homebase.notes (id, household_id, title, body_md, tags, visibility, updated_at)
    values (ng, hg, 'geheimer Titel', 'geheimer Text', array['geheim'], 'private', pg_temp.z('2100-01-03'))
    on conflict (id) do update set title = excluded.title, body_md = excluded.body_md, tags = excluded.tags,
      visibility = excluded.visibility, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select title = 'WLAN' and body_md = 'Netz: Gast' and tags = '{}' and visibility = 'household'
                                      and deleted_at is null from homebase.notes where id = ng),
    '254 eine gemeinsame Notiz wird nicht direkt privat; der privat gemeinte Inhalt wird verworfen, der Upload hängt nicht');

  -- Privat → gemeinsam geht direkt, mit Signal
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  update homebase.notes set visibility = 'household', updated_at = pg_temp.z('2100-01-01') where id = nw;
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale where payload ->> 't' = 'notes') = 1, '255a eine Notiz wird gemeinsam: ein Signal');
  perform pg_temp.als(e);
  perform pg_temp.pruefe((select body_md = 'Entwurf' from homebase.notes where id = nw), '255b und E sieht sie');

  -- Privat stellen (Zeile mit Markierung löschen): taucht nie wieder gemeinsam auf
  perform pg_temp.als(d);
  insert into homebase.notes (id, household_id, title, body_md) values (nm, hg, 'Überraschung', 'alt');
  perform pg_temp.als(e);
  update homebase.notes set body_md = 'E war schneller', updated_at = pg_temp.z('2100-02-01') where id = nm;
  perform pg_temp.als(d);
  insert into homebase.notes (id, household_id, title, body_md, tags, pinned, moved_to_private, deleted_at, updated_at)
    values (nm, hg, 'geheimer Titel', 'geheimer Text', array['geheim'], true, true, now(), pg_temp.z('2100-01-01'))
    on conflict (id) do update set title = excluded.title, body_md = excluded.body_md, tags = excluded.tags,
      pinned = excluded.pinned, visibility = excluded.visibility,
      moved_to_private = excluded.moved_to_private, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select moved_to_private and deleted_at is not null and title = 'Überraschung'
                                      and body_md = 'E war schneller' and tags = '{}' and not pinned
                                      and updated_at = pg_temp.z('2100-02-01') from homebase.notes where id = nm),
    '256a privat stellen gewinnt auch gegen eine neuere Änderung; der private Inhalt landet nicht in der alten Zeile');
  perform pg_temp.als(e);
  insert into homebase.notes (id, household_id, title, body_md, moved_to_private, deleted_at, updated_at)
    values (nm, hg, 'offline von E', 'offline von E', false, null, pg_temp.z('2100-03-01'))
    on conflict (id) do update set title = excluded.title, body_md = excluded.body_md, visibility = excluded.visibility,
      moved_to_private = excluded.moved_to_private, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select moved_to_private and deleted_at is not null and body_md = 'E war schneller'
                                      from homebase.notes where id = nm),
    '256b eine spätere Offline-Änderung von E holt die Notiz nicht zurück, und E''s Upload hängt nicht');
  update homebase.notes set body_md = 'zu alt', deleted_at = null, moved_to_private = false, updated_at = pg_temp.z('2100-02-15') where id = nm;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and (select deleted_at is not null and body_md = 'E war schneller' from homebase.notes where id = nm),
    '256g auch eine ältere Fassung holt sie nicht zurück');
  update homebase.notes set moved_to_private = true, deleted_at = now(), created_by = e, updated_at = pg_temp.z('2100-01-05') where id = nw;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select not moved_to_private and deleted_at is null and created_by = d and body_md = 'Entwurf'
                                      from homebase.notes where id = nw),
    '256c E kann D''s gemeinsame Notiz nicht privat stellen, auch nicht mit sich selbst als Ersteller');
  perform pg_temp.als(d);
  insert into homebase.notes (id, household_id, title, body_md, tags, pinned, moved_to_private, deleted_at)
    values (nn, hg, 'geheimer Titel', 'geheimer Text', array['geheim'], true, true, null);
  perform pg_temp.pruefe((select title = '–' and body_md = '' and tags = '{}' and not pinned and deleted_at is not null
                            from homebase.notes where id = nn),
    '256d nie gemeinsam gewesen: von der Notiz bleibt für die anderen kein Inhalt');
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.notes (id, household_id, title, visibility) values (nv, hg, 'Nur D', 'private');
  insert into homebase.notes (id, household_id, title, body_md, tags, pinned, moved_to_private, deleted_at, updated_at)
    values (nv, hg, 'geheimer Titel', 'geheimer Text', array['geheim'], true, true, now(), pg_temp.z('2100-01-01'))
    on conflict (id) do update set title = excluded.title, body_md = excluded.body_md, tags = excluded.tags,
      pinned = excluded.pinned, visibility = excluded.visibility,
      moved_to_private = excluded.moved_to_private, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  perform pg_temp.pruefe((select visibility = 'private' and deleted_at is not null and title = 'Nur D' and body_md = ''
                                 and tags = '{}' and not pinned
                            from homebase.notes where id = nv), '256e offline gemeinsam und wieder privat: die Zeile bleibt privat');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 0, '256h dabei entsteht kein Signal');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(not exists (select 1 from homebase.notes where id = nv), '256f und E bekommt sie nie zu sehen');
  perform pg_temp.als(d);
  update homebase.notes set deleted_at = now(), updated_at = pg_temp.z('2100-04-01') where id = nw;
  update homebase.notes set deleted_at = null, updated_at = pg_temp.z('2100-04-02') where id = nw;
  perform pg_temp.pruefe((select deleted_at is null from homebase.notes where id = nw), '257 normales Löschen lässt sich rückgängig machen');

  -- E als Gast: gemeinsame Notizen nur lesen
  perform homebase.set_member_role(me1, 'guest');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(exists (select 1 from homebase.notes where id = ng) and not exists (select 1 from homebase.notes where id = np)
      and exists (select 1 from homebase.notes where id = ne),
    '258a ein Gast sieht nur gemeinsame Notizen und die eigenen von früher');
  update homebase.notes set body_md = 'vom Gast', updated_at = pg_temp.z('2100-05-01') where id in (ng, ne);
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '258b ein Gast kann keine Notiz ändern oder darin etwas abhaken');
  begin
    insert into homebase.notes (id, household_id, title) values (gen_random_uuid(), hg, 'Gast');
    raise exception 'FEHLER: 258c ein Gast darf keine Notiz anlegen';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.als(d);
  perform homebase.set_member_role(me1, 'member');

  -- Haushalt hq verschwindet später mit D's Konto; unsinnige Werte, echtes Löschen, Fremde
  insert into homebase.notes (id, household_id, title) values (gen_random_uuid(), hq, 'Allein');
  begin
    insert into homebase.notes (id, household_id, title) values (gen_random_uuid(), hg, '');
    raise exception 'FEHLER: 259a eine Notiz braucht einen Titel';
  exception when check_violation then null;
  end;
  begin
    insert into homebase.notes (id, household_id, title, body_md) values (gen_random_uuid(), hg, 'x', repeat('x', 50001));
    raise exception 'FEHLER: 259b der Text ist auf 50.000 Zeichen begrenzt';
  exception when check_violation then null;
  end;
  begin
    delete from homebase.notes where id = ng;
    raise exception 'FEHLER: 259c echtes Löschen von Notizen muss verboten sein';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.als(b);
  perform pg_temp.pruefe(not exists (select 1 from homebase.notes where household_id = hg), '260a ein fremdes Konto sieht keine Notizen');
  begin
    insert into homebase.notes (id, household_id, title) values (gen_random_uuid(), hg, 'fremd');
    raise exception 'FEHLER: 260b ein fremdes Konto darf hier keine Notiz anlegen';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.als(d);

  -- Echtes Löschen verboten, Fremde sehen und schreiben nichts
  begin
    delete from homebase.tasks where id = tg;
    raise exception 'FEHLER: 214a echtes Löschen von Aufgaben muss verboten sein';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from homebase.task_completions where id = cg;
    raise exception 'FEHLER: 214b echtes Löschen der Historie muss verboten sein';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.als(b);
  perform pg_temp.pruefe(not exists (select 1 from homebase.tasks where household_id = hg)
      and not exists (select 1 from homebase.task_completions where household_id = hg),
    '215a ein fremdes Konto sieht keine Aufgaben');
  begin
    insert into homebase.tasks (id, household_id, title) values (gen_random_uuid(), hg, 'fremd');
    raise exception 'FEHLER: 215b ein fremdes Konto darf hier keine Aufgabe anlegen';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.als(d);

  -- ================================================================ 0019: Fotos in Notizen (D Eigentümer, E Mitglied in hg)
  wg := hg::text || '/notizen/' || gen_random_uuid()::text || '.webp';
  wd := hg::text || '/privat/' || d::text || '/' || gen_random_uuid()::text || '.webp';
  we := hg::text || '/privat/' || e::text || '/' || gen_random_uuid()::text || '.jpg';
  insert into storage.objects (bucket_id, name) values ('homebase-files', wg), ('homebase-files', wd);
  perform pg_temp.pruefe((select count(*) from storage.objects where name in (wg, wd)) = 2,
    '265 D lädt ein gemeinsames und ein privates Notizfoto hoch und sieht beide');
  update storage.objects set name = hg::text || '/notizen/' || gen_random_uuid()::text || '.webp' where name = wd;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '266 ein Foto lässt sich nicht verschieben oder umbenennen, auch nicht das eigene');
  foreach ziel in array array[
    hg::text || '/privat/' || gen_random_uuid()::text || '.webp',                              -- ohne Person
    hg::text || '/notizen/' || d::text || '/' || gen_random_uuid()::text || '.webp',           -- Unterordner
    hg::text || '/privat/' || d::text || '/../' || gen_random_uuid()::text || '.webp',
    hg::text || '/privat/' || d::text || '/' || gen_random_uuid()::text || '.pdf',
    hg::text || '/notizen/' || gen_random_uuid()::text || '.mp4',
    hg::text || '/Notizen/' || gen_random_uuid()::text || '.webp'] loop
    begin
      insert into storage.objects (bucket_id, name) values ('homebase-files', ziel);
      raise exception 'FEHLER: 267 Pfad in falscher Form muss abgelehnt werden: %', ziel;
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- E (Mitglied): gemeinsam ja, D's private Fotos weder sehen noch löschen noch dort etwas ablegen
  perform pg_temp.als(e);
  insert into storage.objects (bucket_id, name) values ('homebase-files', we);
  perform pg_temp.pruefe(exists (select 1 from storage.objects where name = wg)
      and exists (select 1 from storage.objects where name = we)
      and not exists (select 1 from storage.objects where name = wd),
    '268 E sieht das gemeinsame und das eigene private Foto, nicht das private von D');
  begin
    insert into storage.objects (bucket_id, name)
      values ('homebase-files', hg::text || '/privat/' || d::text || '/' || gen_random_uuid()::text || '.webp');
    raise exception 'FEHLER: 269 ein Mitglied darf nichts in den privaten Ordner einer anderen Person legen';
  exception when insufficient_privilege then null;
  end;
  delete from storage.objects where name = wd;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '270 E kann D''s privates Foto nicht löschen');
  ziel := hg::text || '/notizen/' || gen_random_uuid()::text || '.webp';
  insert into storage.objects (bucket_id, name) values ('homebase-files', ziel);
  delete from storage.objects where name = ziel;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1, '271 Mitglieder dürfen gemeinsame Fotos hochladen und löschen');

  -- D ist Eigentümer des Haushalts und kommt trotzdem nicht an E's private Fotos
  perform pg_temp.als(d);
  perform pg_temp.pruefe(not exists (select 1 from storage.objects where name = we)
      and exists (select 1 from storage.objects where name = wd),
    '272a auch der Eigentümer sieht private Fotos anderer nicht; das eigene ist nach E''s Versuch noch da');
  begin
    insert into storage.objects (bucket_id, name)
      values ('homebase-files', hg::text || '/privat/' || e::text || '/' || gen_random_uuid()::text || '.webp');
    raise exception 'FEHLER: 272b auch der Eigentümer darf nichts in den privaten Ordner einer anderen Person legen';
  exception when insufficient_privilege then null;
  end;
  delete from storage.objects where name = we;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '272c und dort nichts löschen');

  -- E als Gast: gemeinsame Fotos ansehen, sonst nichts
  perform homebase.set_member_role(me1, 'guest');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(exists (select 1 from storage.objects where name = wg)
      and not exists (select 1 from storage.objects where name = wd), '273a ein Gast sieht nur gemeinsame Fotos');
  foreach ziel in array array[
    hg::text || '/notizen/' || gen_random_uuid()::text || '.webp',
    hg::text || '/privat/' || e::text || '/' || gen_random_uuid()::text || '.webp',
    hg::text || '/privat/' || d::text || '/' || gen_random_uuid()::text || '.webp'] loop
    begin
      insert into storage.objects (bucket_id, name) values ('homebase-files', ziel);
      raise exception 'FEHLER: 273b ein Gast darf keine Notizfotos hochladen: %', ziel;
    exception when insufficient_privilege then null;
    end;
  end loop;
  delete from storage.objects where name in (wg, wd, we);
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '273c ein Gast kann keine Notizfotos löschen');
  perform pg_temp.als(d);
  perform homebase.set_member_role(me1, 'member');

  -- B gehört nicht zum Haushalt
  perform pg_temp.als(b);
  perform pg_temp.pruefe(not exists (select 1 from storage.objects where name in (wg, wd, we, wu)),
    '274a ein fremdes Konto sieht keine Notizfotos');
  foreach ziel in array array[
    hg::text || '/notizen/' || gen_random_uuid()::text || '.webp',
    hg::text || '/privat/' || b::text || '/' || gen_random_uuid()::text || '.webp',
    hg::text || '/privat/' || d::text || '/' || gen_random_uuid()::text || '.webp'] loop
    begin
      insert into storage.objects (bucket_id, name) values ('homebase-files', ziel);
      raise exception 'FEHLER: 274b ein fremdes Konto darf hier keine Notizfotos hochladen: %', ziel;
    exception when insufficient_privilege then null;
    end;
  end loop;
  delete from storage.objects where name in (wg, wd, we);
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '274c und keine löschen');
  begin
    insert into storage.objects (bucket_id, name)
      values ('homebase-files', hb::text || '/privat/' || d::text || '/' || gen_random_uuid()::text || '.webp');
    raise exception 'FEHLER: 275 auch im eigenen Haushalt nichts in den privaten Ordner einer anderen Person';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.als(d);

  -- ================================================================ 0020: Kalender (D Eigentümer, E Mitglied in hg)
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.calendar_events (id, household_id, title, starts_on, start_time, ends_on, end_time, recurrence, participants)
    values (zg, hg, 'Training', '2027-01-05', '18:00', '2027-01-05', '19:30', 'FREQ=WEEKLY;BYDAY=TU', array[me1, ma2, md1, me1]);
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 1
      and (select topic = 'homebase:household:' || hg and payload ->> 't' = 'calendar_events' from signale),
    '278a ein gemeinsamer Termin sendet genau ein Signal');
  perform pg_temp.pruefe((select participants = array[me1, md1] from homebase.calendar_events where id = zg),
    '278b Teilnehmer: Fremde und Doppelte fallen weg, die Reihenfolge bleibt');
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, recurrence, participants, visibility)
    values (zp, hg, 'Überraschung für E', '2027-02-01', '2027-02-02', 'FREQ=YEARLY', array[me1], 'private'),
           (zw, hg, 'Erst privat', '2027-02-01', '2027-02-01', 'FREQ=DAILY', '{}', 'private');
  insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, title, starts_on, ends_on, participants, visibility)
    values (xp, hg, zp, '2028-02-01', 'Geheimer Tag', '2028-02-03', '2028-02-03', array[me1], 'private'),
           (xw, hg, zw, '2027-02-02', 'Verschoben', '2027-02-03', '2027-02-03', '{}', 'household');
  update homebase.calendar_events set notes = 'geheim', updated_at = pg_temp.z('2100-01-01') where id = zp;
  update homebase.calendar_event_changes set notes = 'geheim', updated_at = pg_temp.z('2100-01-01') where id = xp;
  get diagnostics n = row_count;
  execute 'reset role';
  perform pg_temp.pruefe(n = 1 and (select count(*) from signale) = 0, '279a private Termine und ihre einzelnen Tage senden kein Signal');
  perform pg_temp.pruefe((select participants = '{}' from homebase.calendar_events where id = zp)
      and (select participants = '{}' from homebase.calendar_event_changes where id = xp)
      and (select visibility = 'private' from homebase.calendar_event_changes where id = xw),
    '279b private Termine haben keine Teilnehmer, einzelne Tage folgen der Sichtbarkeit des Termins');

  -- E: gemeinsam sehen und ändern, privat weder sehen noch ändern
  perform pg_temp.als(e);
  perform pg_temp.pruefe((select created_by = d and start_time = '18:00' from homebase.calendar_events where id = zg),
    '280a E sieht den gemeinsamen Termin');
  perform pg_temp.pruefe(not exists (select 1 from homebase.calendar_events where id in (zp, zw))
      and not exists (select 1 from homebase.calendar_event_changes where event_id in (zp, zw)),
    '280b privat bleibt privat: E sieht weder D''s private Termine noch deren einzelne Tage');
  update homebase.calendar_events set location = 'Halle 2', created_by = e, household_id = hu, updated_at = pg_temp.z('2100-01-02') where id = zg;
  perform pg_temp.pruefe((select location = 'Halle 2' and created_by = d and household_id = hg from homebase.calendar_events where id = zg),
    '281a E darf den gemeinsamen Termin ändern; Haushalt und Ersteller stehen fest');
  update homebase.calendar_events set location = 'zu alt', updated_at = pg_temp.z('2100-01-01') where id = zg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and (select location = 'Halle 2' from homebase.calendar_events where id = zg), '281b eine ältere Fassung wird verworfen');
  update homebase.calendar_events set title = 'gekapert', updated_at = pg_temp.z('2100-02-01') where id = zp;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '282a E kann D''s privaten Termin nicht ändern');
  update homebase.calendar_event_changes set title = 'gekapert', updated_at = pg_temp.z('2100-02-01') where id = xp;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '282b und auch dessen einzelne Tage nicht');
  begin
    insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, updated_at)
      values (zp, hg, 'gekapert', '2027-02-01', '2027-02-01', pg_temp.z('2100-02-01'))
      on conflict (id) do update set title = excluded.title, visibility = excluded.visibility, updated_at = excluded.updated_at;
    raise exception 'FEHLER: 282c E darf D''s privaten Termin nicht per Upsert übernehmen';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, cancelled)
      values (gen_random_uuid(), hg, zp, '2027-02-01', true);
    raise exception 'FEHLER: 282d E darf an D''s privatem Termin keinen Tag absagen';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, cancelled, updated_at)
      values (xp, hg, zg, '2027-01-26', true, pg_temp.z('2100-02-01'))
      on conflict (id) do update set cancelled = excluded.cancelled, updated_at = excluded.updated_at;
    raise exception 'FEHLER: 282f auch nicht über die Nummer eines privaten Tages und einen gemeinsamen Termin';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, created_by)
      values (gen_random_uuid(), hg, 'untergeschoben', '2027-02-01', '2027-02-01', d);
    raise exception 'FEHLER: 282e E darf keinen Termin im Namen von D anlegen';
  exception when insufficient_privilege then null;
  end;
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, visibility)
    values (ze, hg, 'Privat E', '2027-02-01', '2027-02-01', 'private');
  perform pg_temp.als(d);
  perform pg_temp.pruefe(not exists (select 1 from homebase.calendar_events where id = ze),
    '283a auch der Eigentümer sieht private Termine anderer nicht');
  update homebase.calendar_events set title = 'gekapert', updated_at = pg_temp.z('2100-02-01') where id = ze;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '283b und kann sie nicht ändern');

  -- Ein einzelner Tag der Serie: ändern, absagen, zurücknehmen
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(e);
  insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, title, starts_on, start_time, ends_on, participants)
    values (xg, hg, zg, '2027-01-12', 'Training (später)', '2027-01-13', '20:00', '2027-01-13', array[me1, ma2]);
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 1 and (select payload ->> 't' = 'calendar_event_changes' from signale),
    '284a ein geänderter Tag eines gemeinsamen Termins sendet genau ein Signal');
  perform pg_temp.als(d);
  perform pg_temp.pruefe((select title = 'Training (später)' and created_by = e and participants = array[me1]
                            from homebase.calendar_event_changes where id = xg), '284b D sieht den geänderten Tag, fremde Teilnehmer fallen weg');
  update homebase.calendar_event_changes set cancelled = true, event_id = zp, original_on = '2027-03-01', created_by = d,
         household_id = hq, updated_at = pg_temp.z('2100-01-01') where id = xg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select cancelled and event_id = zg and original_on = '2027-01-12' and created_by = e and household_id = hg
                                      and visibility = 'household' from homebase.calendar_event_changes where id = xg),
    '284c jedes Mitglied darf den Tag absagen; Termin, Tag, Haushalt und Ersteller stehen fest');
  update homebase.calendar_event_changes set cancelled = false, title = 'zu alt', updated_at = pg_temp.z('2099-01-01') where id = xg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and (select cancelled from homebase.calendar_event_changes where id = xg), '284d eine ältere Fassung wird verworfen');
  update homebase.calendar_event_changes set deleted_at = now(), updated_at = pg_temp.z('2100-01-02') where id = xg;
  update homebase.calendar_event_changes set deleted_at = null, cancelled = false, updated_at = pg_temp.z('2100-01-03') where id = xg;
  perform pg_temp.pruefe((select deleted_at is null and not cancelled and title = 'Training (später)' from homebase.calendar_event_changes where id = xg),
    '284e absagen und wieder zurücknehmen verliert nichts');

  -- Gemeinsam → privat direkt (Gerät mit altem Stand): Privat Gemeintes wird nie für alle sichtbar
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, notes, visibility, updated_at)
    values (zg, hg, 'geheimer Titel', '2027-05-05', '2027-05-05', 'geheim', 'private', pg_temp.z('2100-01-03'))
    on conflict (id) do update set title = excluded.title, starts_on = excluded.starts_on, ends_on = excluded.ends_on,
      notes = excluded.notes, visibility = excluded.visibility, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select title = 'Training' and starts_on = '2027-01-05' and notes is null and visibility = 'household'
                                      and participants = array[me1, md1] and deleted_at is null from homebase.calendar_events where id = zg),
    '285a ein gemeinsamer Termin wird nicht direkt privat; der privat gemeinte Inhalt wird verworfen, der Upload hängt nicht');
  insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, title, starts_on, ends_on, notes, visibility, updated_at)
    values (xg, hg, zg, '2027-01-12', 'geheimer Tag', '2027-01-12', '2027-01-12', 'geheim', 'private', pg_temp.z('2100-01-04'))
    on conflict (id) do update set title = excluded.title, starts_on = excluded.starts_on, ends_on = excluded.ends_on, notes = excluded.notes,
      cancelled = excluded.cancelled, deleted_at = excluded.deleted_at, visibility = excluded.visibility, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select title = 'Training (später)' and starts_on = '2027-01-13' and notes is null and not cancelled
                                      and deleted_at is null and visibility = 'household' from homebase.calendar_event_changes where id = xg),
    '285b ebenso ein einzelner Tag, den es schon gibt');
  insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, title, starts_on, ends_on, location, notes, visibility)
    values (xs, hg, zg, '2027-01-19', 'geheimer Tag', '2027-01-20', '2027-01-20', 'geheim', 'geheim', 'private');
  perform pg_temp.als(e);
  perform pg_temp.pruefe((select title is null and starts_on is null and location is null and notes is null and deleted_at is not null
                            from homebase.calendar_event_changes where id = xs),
    '285c und bei einem neuen Tag bleibt nur eine leere, gelöschte Zeile');
  insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, cancelled, updated_at)
    values (xs, hg, zg, '2027-01-19', true, pg_temp.z('2100-01-01'))
    on conflict (id) do update set cancelled = excluded.cancelled, visibility = excluded.visibility, deleted_at = excluded.deleted_at,
      updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select cancelled and deleted_at is null and visibility = 'household' and original_on = '2027-01-19'
                                      from homebase.calendar_event_changes where id = xs),
    '285d die leere Zeile blockiert niemanden: E kann denselben Tag danach absagen');

  -- Privat → gemeinsam geht direkt, die einzelnen Tage kommen mit
  execute 'reset role';
  delete from signale;
  select server_updated_at into t1 from homebase.calendar_event_changes where id = xw;
  perform pg_temp.als(d);
  update homebase.calendar_events set visibility = 'household', updated_at = pg_temp.z('2100-01-01') where id = zw;
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale where payload ->> 't' = 'calendar_events') = 1, '286a ein Termin wird gemeinsam: ein Signal');
  perform pg_temp.pruefe((select server_updated_at > t1 from homebase.calendar_event_changes where id = xw),
    '286b seine einzelnen Tage sind neu gestempelt, damit die anderen sie herunterladen');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(exists (select 1 from homebase.calendar_events where id = zw)
      and (select title = 'Verschoben' and visibility = 'household' from homebase.calendar_event_changes where id = xw), '286c und E sieht beides');

  -- Privat stellen (Zeile mit Markierung löschen): taucht nie wieder gemeinsam auf
  perform pg_temp.als(d);
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, recurrence)
    values (zm, hg, 'Arzt', '2027-03-01', '2027-03-01', 'FREQ=WEEKLY');
  insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, cancelled) values (xm, hg, zm, '2027-03-08', true);
  perform pg_temp.als(e);
  update homebase.calendar_events set notes = 'E war schneller', updated_at = pg_temp.z('2100-02-01') where id = zm;
  perform pg_temp.als(d);
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, notes, moved_to_private, deleted_at, updated_at)
    values (zm, hg, 'geheimer Titel', '2027-03-02', '2027-03-02', 'geheim', true, now(), pg_temp.z('2100-01-01'))
    on conflict (id) do update set title = excluded.title, starts_on = excluded.starts_on, ends_on = excluded.ends_on, notes = excluded.notes,
      visibility = excluded.visibility, moved_to_private = excluded.moved_to_private, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select moved_to_private and deleted_at is not null and title = 'Arzt' and starts_on = '2027-03-01'
                                      and notes = 'E war schneller' and updated_at = pg_temp.z('2100-02-01') from homebase.calendar_events where id = zm),
    '287a privat stellen gewinnt auch gegen eine neuere Änderung; der private Inhalt landet nicht in der alten Zeile');
  insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, title, starts_on, ends_on, notes, updated_at)
    values (xm, hg, zm, '2027-03-08', 'geheimer Tag', '2027-03-09', '2027-03-09', 'geheim', pg_temp.z('2100-03-01'))
    on conflict (id) do update set title = excluded.title, starts_on = excluded.starts_on, ends_on = excluded.ends_on, notes = excluded.notes,
      cancelled = excluded.cancelled, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select cancelled and title is null and notes is null from homebase.calendar_event_changes where id = xm),
    '287b danach ändert sich auch kein einzelner Tag der alten Zeile mehr, und der Upload hängt nicht');
  perform pg_temp.als(e);
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, moved_to_private, deleted_at, updated_at)
    values (zm, hg, 'offline von E', '2027-03-01', '2027-03-01', false, null, pg_temp.z('2100-03-01'))
    on conflict (id) do update set title = excluded.title, visibility = excluded.visibility, moved_to_private = excluded.moved_to_private,
      deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select moved_to_private and deleted_at is not null and title = 'Arzt' from homebase.calendar_events where id = zm),
    '287c eine spätere Offline-Änderung von E holt den Termin nicht zurück, und E''s Upload hängt nicht');
  update homebase.calendar_events set moved_to_private = true, deleted_at = now(), created_by = e, updated_at = pg_temp.z('2100-01-05') where id = zw;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select not moved_to_private and deleted_at is null and created_by = d from homebase.calendar_events where id = zw),
    '287d E kann D''s gemeinsamen Termin nicht privat stellen');
  perform pg_temp.als(d);
  insert into homebase.calendar_events (id, household_id, title, starts_on, start_time, ends_on, end_time, location, notes, color, recurrence,
      participants, moved_to_private, deleted_at)
    values (zn, hg, 'geheimer Titel', '2027-03-01', '10:00', '2027-03-01', '11:00', 'geheim', 'geheim', 'rot', 'FREQ=DAILY', array[me1], true, null);
  insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, title, starts_on, start_time, ends_on, end_time, location, notes)
    values (xn, hg, zn, '2027-03-02', 'geheimer Tag', '2027-03-02', '10:00', '2027-03-02', '11:00', 'geheim', 'geheim');
  perform pg_temp.pruefe((select title = '–' and starts_on = '2000-01-01' and ends_on = '2000-01-01' and start_time is null and end_time is null
                                 and location is null and notes is null and recurrence is null and participants = '{}' and color = 'grau'
                                 and deleted_at is not null from homebase.calendar_events where id = zn)
      and (select title is null and original_on = '2000-01-01' and starts_on is null and start_time is null and ends_on is null and end_time is null
                  and location is null and notes is null and deleted_at is not null from homebase.calendar_event_changes where id = xn),
    '287e nie gemeinsam gewesen: von Termin und einzelnen Tagen bleibt für die anderen kein Inhalt');
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, visibility)
    values (zv, hg, 'Nur D', '2027-03-01', '2027-03-01', 'private');
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, moved_to_private, deleted_at, updated_at)
    values (zv, hg, 'geheimer Titel', '2027-03-01', '2027-03-01', true, now(), pg_temp.z('2100-01-01'))
    on conflict (id) do update set title = excluded.title, visibility = excluded.visibility,
      moved_to_private = excluded.moved_to_private, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  perform pg_temp.pruefe((select visibility = 'private' and not moved_to_private and deleted_at is not null and title = 'Nur D'
                            from homebase.calendar_events where id = zv), '287f offline gemeinsam und wieder privat: die Zeile bleibt privat');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 0, '287g dabei entsteht kein Signal');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(not exists (select 1 from homebase.calendar_events where id = zv), '287h und E bekommt sie nie zu sehen');
  update homebase.calendar_events set deleted_at = now(), updated_at = pg_temp.z('2100-04-01') where id = zw;
  update homebase.calendar_events set deleted_at = null, updated_at = pg_temp.z('2100-04-02') where id = zw;
  perform pg_temp.pruefe((select deleted_at is null from homebase.calendar_events where id = zw),
    '288 jedes Mitglied darf gemeinsame Termine löschen, und das lässt sich rückgängig machen');

  -- E als Gast: nur lesen
  perform pg_temp.als(d);
  perform homebase.set_member_role(me1, 'guest');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(exists (select 1 from homebase.calendar_events where id = zg)
      and exists (select 1 from homebase.calendar_event_changes where id = xg)
      and not exists (select 1 from homebase.calendar_events where id = zp), '289a ein Gast sieht gemeinsame Termine, private anderer nicht');
  update homebase.calendar_events set title = 'vom Gast', updated_at = pg_temp.z('2100-05-01') where id in (zg, ze);
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '289b ein Gast kann keinen Termin ändern');
  update homebase.calendar_event_changes set cancelled = true, updated_at = pg_temp.z('2100-05-01') where id = xg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '289c und keinen einzelnen Tag');
  begin
    insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on) values (gen_random_uuid(), hg, 'Gast', '2027-01-01', '2027-01-01');
    raise exception 'FEHLER: 289d ein Gast darf keinen Termin anlegen';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, cancelled) values (gen_random_uuid(), hg, zg, '2027-01-26', true);
    raise exception 'FEHLER: 289e ein Gast darf keinen Tag absagen';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.als(d);
  perform homebase.set_member_role(me1, 'member');

  -- Unsinnige Werte
  begin
    insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on) values (gen_random_uuid(), hg, 'x', '2027-01-02', '2027-01-01');
    raise exception 'FEHLER: 290a das Ende darf nicht vor dem Anfang liegen';
  exception when check_violation then null;
  end;
  begin
    insert into homebase.calendar_events (id, household_id, title, starts_on, start_time, ends_on, end_time)
      values (gen_random_uuid(), hg, 'x', '2027-01-01', '18:00', '2027-01-01', '17:00');
    raise exception 'FEHLER: 290b am selben Tag darf die Endzeit nicht vor der Anfangszeit liegen';
  exception when check_violation then null;
  end;
  begin
    insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, end_time) values (gen_random_uuid(), hg, 'x', '2027-01-01', '2027-01-01', '17:00');
    raise exception 'FEHLER: 290c eine Endzeit braucht eine Anfangszeit';
  exception when check_violation then null;
  end;
  begin
    insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, recurrence)
      values (gen_random_uuid(), hg, 'x', '2027-01-01', '2027-01-01', 'FREQ=MONTHLY;BYDAY=TU');
    raise exception 'FEHLER: 290d Wochentage gibt es nur bei wöchentlich';
  exception when check_violation then null;
  end;
  begin
    insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, color) values (gen_random_uuid(), hg, 'x', '2027-01-01', '2027-01-01', '#ff0000');
    raise exception 'FEHLER: 290e nur Farben aus der festen Auswahl';
  exception when check_violation then null;
  end;
  begin
    insert into homebase.calendar_event_changes (id, household_id, event_id, original_on) values (gen_random_uuid(), hg, zg, '2027-01-26');
    raise exception 'FEHLER: 290f ein geänderter Tag braucht Titel und Datum, wenn er nicht abgesagt ist';
  exception when check_violation then null;
  end;
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, recurrence)
    values (gen_random_uuid(), hg, 'Geburtstag Kim', '1955-02-28', '1955-02-28', 'FREQ=YEARLY');
  perform pg_temp.pruefe(exists (select 1 from homebase.calendar_events where household_id = hg and starts_on = '1955-02-28'),
    '290h auch weit zurückliegende Geburtstage gehen');
  insert into homebase.calendar_events (id, household_id, title, starts_on, start_time, ends_on, end_time)
    values (gen_random_uuid(), hg, 'Über Mitternacht', '2027-12-31', '20:00', '2028-01-01', '02:00');
  update homebase.calendar_events set participants = null, updated_at = pg_temp.z('2100-01-01') where household_id = hg and title = 'Über Mitternacht';
  perform pg_temp.pruefe((select participants = '{}' from homebase.calendar_events where household_id = hg and title = 'Über Mitternacht'),
    '290g über Mitternacht geht, gar keine Teilnehmer ist eine leere Liste');

  -- Verweise bleiben im Haushalt, echtes Löschen verboten, Fremde sehen und schreiben nichts
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on) values (zq, hq, 'Allein', '2027-01-01', '2027-01-01');
  insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, cancelled) values (gen_random_uuid(), hq, zq, '2027-01-01', true);
  begin
    insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, cancelled) values (gen_random_uuid(), hg, zq, '2027-01-02', true);
    raise exception 'FEHLER: 291 ein einzelner Tag muss zu einem Termin desselben Haushalts gehören';
  exception when foreign_key_violation then null;
  end;
  begin
    delete from homebase.calendar_events where id = zg;
    raise exception 'FEHLER: 292a echtes Löschen von Terminen muss verboten sein';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from homebase.calendar_event_changes where id = xg;
    raise exception 'FEHLER: 292b echtes Löschen einzelner Tage muss verboten sein';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.als(b);
  perform pg_temp.pruefe(not exists (select 1 from homebase.calendar_events where household_id = hg)
      and not exists (select 1 from homebase.calendar_event_changes where household_id = hg), '293a ein fremdes Konto sieht keine Termine');
  begin
    insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on) values (gen_random_uuid(), hg, 'fremd', '2027-01-01', '2027-01-01');
    raise exception 'FEHLER: 293b ein fremdes Konto darf hier keinen Termin anlegen';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, cancelled) values (gen_random_uuid(), hg, zg, '2027-01-26', true);
    raise exception 'FEHLER: 293c und keinen Tag absagen';
  exception when insufficient_privilege then null;
  end;

  -- Bundesland für die Feiertage
  begin
    perform homebase.set_holiday_region(hg, 'BY');
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'not_owner', '294a ein fremdes Konto kann das Bundesland nicht ändern');
  perform pg_temp.als(e);
  begin
    perform homebase.set_holiday_region(hg, 'BY');
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'not_owner' and (select holiday_region is null from homebase.households where id = hg),
    '294b ein Mitglied ohne Eigentümer-Rolle auch nicht; ohne Auswahl sind keine Feiertage eingestellt');
  execute 'reset role';
  delete from signale;
  select server_updated_at into t1 from homebase.households where id = hg;
  perform pg_temp.als(d);
  perform homebase.set_holiday_region(hg, 'NW');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale where topic = 'homebase:household:' || hg and payload ->> 't' = 'households') = 1
      and (select server_updated_at > t1 from homebase.households where id = hg), '295a der Eigentümer stellt das Bundesland ein, die Geräte erfahren es');
  perform pg_temp.als(e);
  perform pg_temp.pruefe((select holiday_region = 'NW' and name = 'Gemeinsam 7e' from homebase.households where id = hg),
    '295b alle im Haushalt sehen es, der Name bleibt');
  perform pg_temp.als(d);
  begin
    perform homebase.set_holiday_region(hg, 'XX');
    raise exception 'FEHLER: 295c nur die 16 Bundesländer';
  exception when check_violation then null;
  end;
  update homebase.households set holiday_region = 'BY', updated_at = pg_temp.z('2100-01-01') where id = hd;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select holiday_region = 'BY' from homebase.households where id = hd),
    '296a im persönlichen Haushalt geht es über die Synchronisation, also auch offline');
  insert into homebase.households (id, name, updated_at) values (hd, 'Haushalt D', pg_temp.z('2100-01-02'))
    on conflict (id) do update set name = excluded.name, updated_at = excluded.updated_at;
  perform pg_temp.pruefe((select holiday_region = 'BY' from homebase.households where id = hd),
    '296b eine ältere App, die das Feld nicht kennt, löscht es nicht');
  foreach ziel in array array['BW', 'BY', 'BE', 'BB', 'HB', 'HH', 'HE', 'MV', 'NI', 'NW', 'RP', 'SL', 'SN', 'ST', 'SH', 'TH'] loop
    perform homebase.set_holiday_region(hg, ziel);
    perform pg_temp.pruefe((select holiday_region = ziel from homebase.households where id = hg), '295d jedes der 16 Bundesländer geht: ' || ziel);
  end loop;
  perform homebase.set_holiday_region(hg, null);
  perform pg_temp.pruefe((select holiday_region is null from homebase.households where id = hg), '296c „Keine Feiertage anzeigen“ ist wieder leer');

  -- ================================================================ 0021: Finanzplaner (D Eigentümer, E Mitglied in hg)
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.finance_entries (id, household_id, kind, title, category, steps, cancel_by, visibility)
    values (yg, hg, 'expense', 'Miete', 'Wohnen', st, '2027-01-10', 'household'),
           (ym, hg, 'expense', 'Sportkurs', 'Freizeit', st, null, 'household');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 1
      and (select topic = 'homebase:household:' || hg and payload ->> 't' = 'finance_entries' from signale),
    '304 gemeinsame Einträge senden genau ein Signal (Haushalt ohne Gäste)');
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.finance_entries (id, household_id, kind, title, steps, notes)
    values (yp, hg, 'income', 'Gehalt', st, 'geheim'), (yw, hg, 'expense', 'Erst privat', st, null);
  update homebase.finance_entries set notes = 'sehr geheim', updated_at = pg_temp.z('2100-01-01') where id = yp;
  get diagnostics n = row_count;
  execute 'reset role';
  perform pg_temp.pruefe(n = 1 and (select count(*) from signale) = 0
      and (select count(*) from homebase.finance_entries where id in (yp, yw) and visibility = 'private') = 2,
    '305 ohne Angabe ist ein Eintrag privat, und Privates sendet kein Signal');

  -- E (Mitglied): Gemeinsames sehen und ändern, Privates weder sehen noch ändern
  perform pg_temp.als(e);
  perform pg_temp.pruefe((select created_by = d and steps = st and cancel_by = '2027-01-10' from homebase.finance_entries where id = yg),
    '306a ein Mitglied sieht den gemeinsamen Eintrag');
  perform pg_temp.pruefe(not exists (select 1 from homebase.finance_entries where id in (yp, yw)),
    '306b privat bleibt privat: E sieht D''s private Einträge nicht');
  update homebase.finance_entries set title = 'Kaltmiete', created_by = e, household_id = hu, updated_at = pg_temp.z('2100-01-02') where id = yg;
  perform pg_temp.pruefe((select title = 'Kaltmiete' and created_by = d and household_id = hg from homebase.finance_entries where id = yg),
    '307a E darf Gemeinsames ändern; Haushalt und Ersteller stehen fest');
  update homebase.finance_entries set title = 'zu alt', updated_at = pg_temp.z('2100-01-01') where id = yg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and (select title = 'Kaltmiete' from homebase.finance_entries where id = yg), '307b eine ältere Fassung wird verworfen');
  update homebase.finance_entries set title = 'gekapert', updated_at = pg_temp.z('2100-02-01') where id = yp;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '308a E kann D''s privaten Eintrag nicht ändern');
  begin
    insert into homebase.finance_entries (id, household_id, kind, title, steps, updated_at)
      values (yp, hg, 'income', 'gekapert', st, pg_temp.z('2100-02-01'))
      on conflict (id) do update set title = excluded.title, visibility = excluded.visibility, updated_at = excluded.updated_at;
    raise exception 'FEHLER: 308b auch nicht per Upsert übernehmen';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into homebase.finance_entries (id, household_id, kind, title, steps, created_by)
      values (gen_random_uuid(), hg, 'expense', 'untergeschoben', st, d);
    raise exception 'FEHLER: 308c E darf keinen Eintrag im Namen von D anlegen';
  exception when insufficient_privilege then null;
  end;
  insert into homebase.finance_entries (id, household_id, kind, title, steps) values (ye, hg, 'income', 'Gehalt E', st);
  perform pg_temp.als(d);
  update homebase.finance_entries set title = 'gekapert', updated_at = pg_temp.z('2100-02-01') where id = ye;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and not exists (select 1 from homebase.finance_entries where id = ye),
    '309 auch der Eigentümer sieht und ändert private Einträge anderer nicht');

  -- Privat → gemeinsam
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  update homebase.finance_entries set visibility = 'household', updated_at = pg_temp.z('2100-01-01') where id = yw;
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 1, '310a ein Eintrag wird gemeinsam: ein Signal');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(exists (select 1 from homebase.finance_entries where id = yw), '310b und E sieht ihn');

  -- Gemeinsam → privat: nie direkt, nur als Umzug, nur durch D; der Rest ist leer
  perform pg_temp.als(d);
  update homebase.finance_entries set visibility = 'private', title = 'heimlich', updated_at = pg_temp.z('2100-01-02') where id = yw;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select visibility = 'household' and title = 'Erst privat' from homebase.finance_entries where id = yw),
    '311a direkt privat stellen wird verworfen, ohne hängen zu bleiben');
  perform pg_temp.als(e);
  update homebase.finance_entries set moved_to_private = true, deleted_at = now(), updated_at = pg_temp.z('2100-01-05') where id = ym;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select not moved_to_private and deleted_at is null and title = 'Sportkurs' from homebase.finance_entries where id = ym),
    '311b E darf D''s Eintrag nicht privat stellen');
  update homebase.finance_entries set notes = 'E war schneller', updated_at = pg_temp.z('2100-02-01') where id = ym;
  perform pg_temp.als(d);
  insert into homebase.finance_entries (id, household_id, kind, title, category, steps, visibility, moved_to_private, deleted_at, updated_at)
    values (ym, hg, 'expense', 'Sportkurs', 'Freizeit', st, 'household', true, now(), pg_temp.z('2100-01-10'))
    on conflict (id) do update set title = excluded.title, steps = excluded.steps, visibility = excluded.visibility,
      moved_to_private = excluded.moved_to_private, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select moved_to_private and deleted_at is not null and title = '–' and category is null and notes is null
                                      and steps = leer and updated_at = pg_temp.z('2100-02-01') from homebase.finance_entries where id = ym),
    '311c D stellt privat: gewinnt auch gegen Neueres, und auf dem Server bleiben keine Beträge liegen');
  perform pg_temp.als(e);
  update homebase.finance_entries set title = 'Sportkurs', steps = st, deleted_at = null, moved_to_private = false, updated_at = pg_temp.z('2100-03-01') where id = ym;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select moved_to_private and deleted_at is not null and title = '–' from homebase.finance_entries where id = ym),
    '311d danach kann ihn niemand zurückholen, auch kein Gerät mit altem Stand');
  perform pg_temp.als(d);
  insert into homebase.finance_entries (id, household_id, kind, title, category, steps, once_on, notes, visibility, moved_to_private, deleted_at)
    values (yn, hg, 'income', 'Bonus', 'Arbeit', st, '2027-01-01', 'geheim', 'household', true, now());
  perform pg_temp.pruefe((select title = '–' and kind = 'expense' and category is null and steps = leer and once_on is null and notes is null
                            and deleted_at is not null from homebase.finance_entries where id = yn),
    '312 vor dem ersten Hochladen privat gestellt: der Inhalt wird gar nicht erst gespeichert');
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  insert into homebase.finance_entries (id, household_id, kind, title, steps) values (yv, hg, 'expense', 'Hin und her', st);
  insert into homebase.finance_entries (id, household_id, kind, title, steps, visibility, moved_to_private, deleted_at, updated_at)
    values (yv, hg, 'expense', 'Hin und her', st, 'household', true, now(), pg_temp.z('2100-01-01'))
    on conflict (id) do update set title = excluded.title, visibility = excluded.visibility, moved_to_private = excluded.moved_to_private,
      deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  perform pg_temp.pruefe((select visibility = 'private' and not moved_to_private and deleted_at is not null from homebase.finance_entries where id = yv),
    '313a offline gemeinsam und wieder privat: die Zeile bleibt privat');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 0, '313b dabei entsteht kein Signal');
  perform pg_temp.als(d);
  update homebase.finance_entries set deleted_at = now(), updated_at = pg_temp.z('2100-04-01') where id = yw;
  update homebase.finance_entries set deleted_at = null, updated_at = pg_temp.z('2100-04-02') where id = yw;
  perform pg_temp.pruefe((select deleted_at is null and steps = st from homebase.finance_entries where id = yw),
    '314 normales Löschen lässt sich rückgängig machen, samt Beträgen');

  -- E als Gast: sieht vom Finanzbereich GAR NICHTS
  perform homebase.set_member_role(me1, 'guest');
  perform pg_temp.als(e);
  perform pg_temp.pruefe(exists (select 1 from homebase.calendar_events where id = zg),
    '315a Gegenprobe: E ist Gast und sieht gemeinsame Termine weiterhin');
  perform pg_temp.pruefe((select count(*) from homebase.finance_entries) = 0,
    '315b ein Gast sieht keinen einzigen Finanzeintrag, weder gemeinsame noch fremde private noch eigene von früher');
  update homebase.finance_entries set title = 'vom Gast', updated_at = pg_temp.z('2100-05-01') where id in (yg, yw, ye);
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '315c ein Gast kann nichts ändern');
  begin
    insert into homebase.finance_entries (id, household_id, kind, title, steps) values (gen_random_uuid(), hg, 'expense', 'Gast', st);
    raise exception 'FEHLER: 315d ein Gast darf nichts anlegen, auch nichts Privates';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into homebase.finance_entries (id, household_id, kind, title, steps, updated_at) values (yg, hg, 'expense', 'Gast', st, pg_temp.z('2100-05-01'))
      on conflict (id) do update set title = excluded.title, updated_at = excluded.updated_at;
    raise exception 'FEHLER: 315e auch nicht per Upsert auf einen gemeinsamen Eintrag';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(d);
  update homebase.finance_entries set notes = 'mit Gast im Haushalt', updated_at = pg_temp.z('2100-05-02') where id = yg;
  get diagnostics n = row_count;
  execute 'reset role';
  perform pg_temp.pruefe(n = 1 and (select count(*) from signale) = 0,
    '315g mit einem Gast im Haushalt geht kein Signal raus: Er erfährt auch nicht, wann sich etwas ändert');
  perform pg_temp.als(d);
  perform homebase.set_member_role(me1, 'member');
  perform pg_temp.als(e);
  perform pg_temp.pruefe((select title = 'Kaltmiete' from homebase.finance_entries where id = yg)
      and exists (select 1 from homebase.finance_entries where id = ye),
    '315f wieder Mitglied: Gemeinsames und die eigenen privaten Einträge sind wieder da');

  -- Unbrauchbare Werte
  perform pg_temp.als(d);
  foreach falsch in array array[
    '[]', '{}', '"x"', '[1]', '[null]',
    '[{"cents":100,"every":1}]', '[{"from":"2026-01-01","every":1}]', '[{"from":"2026-01-01","cents":100}]',
    '[{"from":"2026-01-15","cents":100,"every":1}]', '[{"from":"2026-13-01","cents":100,"every":1}]',
    '[{"from":"2026-01-01","cents":-100,"every":1}]', '[{"from":"2026-01-01","cents":9.99,"every":1}]',
    '[{"from":"2026-01-01","cents":"100","every":1}]', '[{"from":"2026-01-01","cents":1000000000,"every":1}]',
    '[{"from":"2026-01-01","cents":100,"every":2}]', '[{"from":"2026-01-01","cents":100,"every":1,"due":"2026-02-31"}]',
    '[{"from":"2026-01-01","cents":100,"every":1,"due":5}]', '[{"from":"2026-01-01","cents":100,"every":1,"iban":"x"}]',
    '[{"from":"2026-02-01","cents":100,"every":1},{"from":"2026-01-01","cents":200,"every":1}]',
    '[{"from":"2026-01-01","cents":100,"every":1},{"from":"2026-01-01","cents":200,"every":1}]']::jsonb[] loop
    begin
      insert into homebase.finance_entries (id, household_id, kind, title, steps) values (gen_random_uuid(), hg, 'expense', 'x', falsch);
      raise exception 'FEHLER: 316 unbrauchbare Stufen müssen abgelehnt werden: %', falsch;
    exception when check_violation then null;
    end;
  end loop;
  insert into homebase.finance_entries (id, household_id, kind, title, category, steps, once_on)
    values (gen_random_uuid(), hg, 'budget', 'Lebensmittel', 'Lebensmittel', '[{"from":"2026-01-01","cents":30000,"every":1}]', null),
           (gen_random_uuid(), hg, 'expense', 'Reifen', null, '[{"from":"2026-12-01","cents":32000,"every":1,"due":null}]', '2026-12-09'),
           (gen_random_uuid(), hg, 'expense', 'Gratismonat', null, '[{"from":"2026-12-01","cents":0,"every":12,"due":"2028-02-29"}]', null);
  perform pg_temp.pruefe((select count(*) from homebase.finance_entries where household_id = hg and title in ('Lebensmittel', 'Reifen', 'Gratismonat')) = 3,
    '317a Budget, Einmaliges, 0 € und der 29. Februar gehen');
  begin
    insert into homebase.finance_entries (id, household_id, kind, title, steps) values (gen_random_uuid(), hg, 'budget', 'x', leer);
    raise exception 'FEHLER: 317b ein Budget braucht eine Kategorie';
  exception when check_violation then null;
  end;
  begin
    insert into homebase.finance_entries (id, household_id, kind, title, category, steps, once_on)
      values (gen_random_uuid(), hg, 'budget', 'x', 'x', leer, '2026-12-01');
    raise exception 'FEHLER: 317c ein Budget ist nie einmalig';
  exception when check_violation then null;
  end;
  begin
    insert into homebase.finance_entries (id, household_id, kind, title, steps) values (gen_random_uuid(), hg, 'expense', '', st);
    raise exception 'FEHLER: 317d ein Eintrag braucht eine Bezeichnung';
  exception when check_violation then null;
  end;
  begin
    delete from homebase.finance_entries where id = yg;
    raise exception 'FEHLER: 318 echtes Löschen muss verboten sein';
  exception when insufficient_privilege then null;
  end;
  insert into homebase.finance_entries (id, household_id, kind, title, steps, visibility) values (yq, hq, 'expense', 'Allein', st, 'household');
  perform pg_temp.als(b);
  perform pg_temp.pruefe(not exists (select 1 from homebase.finance_entries where household_id = hg), '319a ein fremdes Konto sieht keine Finanzen');
  begin
    insert into homebase.finance_entries (id, household_id, kind, title, steps) values (gen_random_uuid(), hg, 'expense', 'fremd', st);
    raise exception 'FEHLER: 319b und darf hier nichts anlegen';
  exception when insufficient_privilege then null;
  end;

  perform pg_temp.als(d);
  res := homebase.account_deletion_overview();
  perform pg_temp.pruefe(res -> 'blocked' = '["Gemeinsam 7e"]'
      and res -> 'delete' = '["Allein 7e", "Früher geteilt 7e", "Haushalt D"]' and res -> 'keep' = '[]',
    '186 Übersicht: einziger Eigentümer mit anderen Mitgliedern = gesperrt, Rest wird gelöscht');
  begin
    perform homebase.delete_account(d);
    raise exception 'FEHLER: 187 niemand darf das Löschen direkt aufrufen, auch nicht für das eigene Konto';
  exception when insufficient_privilege then null;
  end;
  begin
    perform homebase.account_deletion_files(a);
    raise exception 'FEHLER: 187b niemand darf Dateilisten anderer Konten abrufen';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
  begin
    perform homebase.account_deletion_files(d);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  perform pg_temp.pruefe(msg = 'last_owner', '188a Sperre greift, bevor Fotos gelöscht werden');
  begin
    perform homebase.delete_account(d);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  execute 'reset role';
  perform pg_temp.pruefe(msg = 'last_owner' and exists (select 1 from auth.users where id = d)
      and (select count(*) from homebase.households where id in (hd, hg, hq, hu) and deleted_at is null) = 4,
    '188 Sperre auch beim Löschen selbst, und nichts ist verändert');

  -- Fremde Daten vorher merken (alles, was nicht zu D's Haushalten gehört, auch echte Daten)
  vorher := pg_temp.abdruck(array[hd, hg, hq, hu, hw], d);

  perform pg_temp.als(d);
  perform homebase.set_member_role(me1, 'owner');
  res := homebase.account_deletion_overview();
  perform pg_temp.pruefe(res -> 'blocked' = '[]' and res -> 'keep' = '["Gemeinsam 7e"]',
    '189 mit einem zweiten Eigentümer ist das Löschen frei, der Haushalt bleibt');

  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
  res := homebase.account_deletion_files(d);
  perform pg_temp.pruefe((select count(*) from jsonb_array_elements_text(res) x where x like hd::text || '/%') = 1
      and not exists (select 1 from jsonb_array_elements_text(res) x where x like hg::text || '/%' and x <> wd),
    '190 nur Fotos aus Haushalten, die verschwinden, nicht aus dem gemeinsamen');
  perform pg_temp.pruefe(res ? wd and res ? wu and not res ? wg and not res ? we and jsonb_array_length(res) = 3,
    '276 dazu das eigene private Notizfoto, aber weder gemeinsame noch private Notizfotos anderer');
  perform homebase.delete_account(d);
  begin
    perform homebase.delete_account(d);
    msg := 'ok';
  exception when others then msg := sqlerrm;
  end;
  execute 'reset role';
  set constraints all immediate;  -- aufgeschobene Prüfungen jetzt auslösen, nicht erst beim commit
  set constraints all deferred;
  perform pg_temp.pruefe(msg = 'user_not_found', '191 zweiter Versuch nach Erfolg: Konto gibt es nicht mehr');
  perform pg_temp.pruefe(not exists (select 1 from auth.users where id = d)
      and not exists (select 1 from homebase.profiles where id = d)
      and not exists (select 1 from homebase.households where id in (hd, hq))
      and not exists (select 1 from homebase.shopping_lists where household_id in (hd, hq, hu))
      and not exists (select 1 from homebase.pantry_stock where household_id = hd),
    '192 Konto, Profil, persönlicher und alleiniger Haushalt sind samt Inhalt endgültig weg');
  perform pg_temp.pruefe(exists (select 1 from homebase.households where id = hg and deleted_at is null and created_by = e)
      and exists (select 1 from homebase.shopping_lists where id = lg and created_by = e)
      and exists (select 1 from homebase.items where id = ig and created_by = e)
      and exists (select 1 from homebase.shopping_list_entries
                   where id = eg and created_by = e and checked_at is not null and checked_by is null),
    '193 gemeinsame Daten bleiben, auch abgehakt; Ersteller ist jetzt E');
  perform pg_temp.pruefe(not exists (select 1 from homebase.tasks where id in (tp, tu, tv))
      and not exists (select 1 from homebase.task_completions where id = cp)
      and not exists (select 1 from homebase.tasks where household_id in (hd, hq, hu))
      and not exists (select 1 from homebase.task_completions where household_id in (hd, hq, hu)),
    '216 private Aufgaben des gelöschten Kontos sind samt Historie endgültig weg, nicht übergeben');
  perform pg_temp.pruefe((select created_by = e and assigned_to = me1 and visibility = 'household' from homebase.tasks where id = tg)
      and (select created_by = e and completed_by = md1 from homebase.task_completions where id = cg)
      and exists (select 1 from homebase.tasks where id = ts and created_by = e)
      and (select count(*) from homebase.tasks where id in (tm, tn) and created_by = e and deleted_at is not null) = 2
      and exists (select 1 from homebase.task_completions where id = cs and created_by = e and completed_by = md1)
      and exists (select 1 from homebase.tasks where id = te and created_by = e and visibility = 'private'),
    '217 gemeinsame Aufgaben und Historie bleiben (erledigt vom ehemaligen Mitglied), E''s private bleibt privat');
  perform pg_temp.pruefe(not exists (select 1 from homebase.tasks where id = tk)
      and not exists (select 1 from homebase.task_categories where id = kq)
      and (select created_by = e and deleted_at is null and name = 'Badezimmer' from homebase.task_categories where id = kg)
      and (select created_by = e and category_id = kg and rotation = array[me1, md1] from homebase.tasks where id = tr)
      and (select completed_by = md1 and assigned_to = me1 from homebase.task_completions where id = cr),
    '242 Konto gelöscht: Kategorien, Putzaufgabe und Verlauf bleiben im gemeinsamen Haushalt, Privates ist weg');
  perform pg_temp.pruefe(not exists (select 1 from homebase.notes where id in (np, nv, nu))
      and not exists (select 1 from homebase.notes where household_id in (hd, hq, hu)),
    '261 private Notizen des gelöschten Kontos sind endgültig weg, nicht übergeben; ebenso alle in verschwundenen Haushalten');
  perform pg_temp.pruefe((select created_by = e and deleted_at is null and body_md = 'Netz: Gast' from homebase.notes where id = ng)
      and exists (select 1 from homebase.notes where id = nw and created_by = e and visibility = 'household')
      and (select count(*) from homebase.notes where id in (nm, nn) and created_by = e and deleted_at is not null) = 2
      and exists (select 1 from homebase.notes where id = ne and created_by = e and visibility = 'private'),
    '262 gemeinsame Notizen bleiben mit Text und gehören jetzt E, E''s private bleibt privat');
  perform pg_temp.pruefe(not exists (select 1 from homebase.calendar_events where id in (zp, zv, zu, zq))
      and not exists (select 1 from homebase.calendar_event_changes where id = xp)
      and not exists (select 1 from homebase.calendar_events where household_id in (hd, hq, hu))
      and not exists (select 1 from homebase.calendar_event_changes where household_id in (hd, hq, hu)),
    '297 private Termine des gelöschten Kontos sind samt einzelnen Tagen endgültig weg, nicht übergeben');
  perform pg_temp.pruefe((select created_by = e and participants = array[me1, md1] and location = 'Halle 2' from homebase.calendar_events where id = zg)
      and (select title = 'Training (später)' and created_by = e from homebase.calendar_event_changes where id = xg)
      and (select created_by = e and title = 'Verschoben' from homebase.calendar_event_changes where id = xw)
      and (select count(*) from homebase.calendar_events where id in (zm, zn) and created_by = e and deleted_at is not null) = 2
      and exists (select 1 from homebase.calendar_events where id = ze and created_by = e and visibility = 'private'),
    '298 gemeinsame Termine und einzelne Tage bleiben und gehören jetzt E, E''s private bleiben privat');
  perform pg_temp.pruefe(not exists (select 1 from homebase.finance_entries where id in (yp, yv, yu, yq))
      and not exists (select 1 from homebase.finance_entries where household_id in (hd, hq, hu))
      and not exists (select 1 from homebase.finance_entries where household_id = hg and visibility = 'private' and created_by <> e),
    '320 private Finanzen des gelöschten Kontos sind endgültig weg, nicht übergeben');
  perform pg_temp.pruefe((select created_by = e and title = 'Kaltmiete' and steps = st from homebase.finance_entries where id = yg)
      and exists (select 1 from homebase.finance_entries where id = yw and created_by = e and visibility = 'household')
      and (select count(*) from homebase.finance_entries where id in (ym, yn) and created_by = e and deleted_at is not null) = 2
      and exists (select 1 from homebase.finance_entries where id = ye and created_by = e and visibility = 'private'),
    '321 gemeinsame Finanzen bleiben und gehören jetzt E, E''s private bleiben privat');
  perform pg_temp.pruefe(not exists (select 1 from homebase.household_invitations
                   where household_id = hg and used_at is null and revoked_at is null),
    '194 offene Einladungen des Kontos sind zurückgezogen');
  perform pg_temp.pruefe(vorher = pg_temp.abdruck(array[hd, hg, hq, hu, hw], d),
    '195 alle anderen Haushalte, Mitglieder, Inhalte, Profile, Konten und die Dateien sind unverändert');

  perform pg_temp.als(e);
  perform pg_temp.pruefe((select count(*) from homebase.household_members where household_id = hg and user_id is null
                           and display_name is null and deleted_at is not null and account_deleted_at is not null) = 1
      and homebase_private.is_household_owner(hg),
    '196 E sieht ein ehemaliges Mitglied ohne Konto und Namen und bleibt Eigentümer');
  perform pg_temp.pruefe(not exists (select 1 from homebase.households where id = hu)
      and (select count(*) from homebase.household_members
            where household_id in (hu, hw) and user_id = e and deleted_at is not null) = 2,
    '197 früheres Mitglied: behält nur die eigene beendete Mitgliedschaft (Gerät räumt auf)');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from homebase.households
                           where id in (hu, hw) and deleted_at is not null and created_by = e and name = 'Gelöschter Haushalt') = 2
      and not exists (select 1 from homebase.household_members where household_id in (hu, hw) and user_id is distinct from e),
    '197b vom früher geteilten Haushalt bleibt nur ein leerer, gelöschter Platzhalter ohne Namen');
  perform pg_temp.als(e);
  update homebase.shopping_list_entries set quantity = 2, checked_by = d, updated_at = pg_temp.z('2100-06-01') where id = eg;
  perform pg_temp.pruefe((select quantity = 2 and checked_by is null from homebase.shopping_list_entries where id = eg),
    '198 verspätete Änderung mit gelöschtem Konto in „abgehakt von“ bleibt nicht hängen');
  update homebase.tasks set assigned_to = md1, updated_at = pg_temp.z('2100-06-01') where id = tg;
  perform pg_temp.pruefe((select assigned_to = md1 from homebase.tasks where id = tg),
    '218 verspätete Änderung mit ehemaligem Mitglied als zuständig bleibt nicht hängen');
  update homebase.tasks set rotation = array[md1, me1], updated_at = pg_temp.z('2100-06-01') where id = tr;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select rotation = array[md1, me1] from homebase.tasks where id = tr),
    '243 verspätete Änderung mit ehemaligem Mitglied in der Reihenfolge bleibt nicht hängen');
  update homebase.calendar_events set participants = array[md1, me1], updated_at = pg_temp.z('2100-06-01') where id = zg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select participants = array[md1, me1] from homebase.calendar_events where id = zg),
    '299 verspätete Änderung mit ehemaligem Mitglied als Teilnehmer bleibt nicht hängen');
  -- Noch gültiger Anmelde-Schein eines gelöschten Kontos (läuft erst nach bis zu 1 Stunde ab)
  perform pg_temp.als(d);
  perform pg_temp.pruefe(not exists (select 1 from homebase.households)
      and not exists (select 1 from homebase.shopping_lists), '199 das gelöschte Konto sieht nichts mehr');
  begin
    insert into homebase.households (id, name) values (hd, 'wieder da');
    raise exception 'FEHLER: 199b ein gelöschtes Konto darf nichts mehr anlegen';
  exception when foreign_key_violation then null;
  end;
  execute 'reset role';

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
    perform 1 from homebase.tasks;
    raise exception 'FEHLER: 219 Nicht angemeldete Besucher dürfen keine Aufgaben lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from homebase.task_completions;
    raise exception 'FEHLER: 220 Nicht angemeldete Besucher dürfen keine Historie lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from homebase.task_categories;
    raise exception 'FEHLER: 244 Nicht angemeldete Besucher dürfen keine Kategorien lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from homebase.notes;
    raise exception 'FEHLER: 263 Nicht angemeldete Besucher dürfen keine Notizen lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from homebase.calendar_events;
    raise exception 'FEHLER: 300 Nicht angemeldete Besucher dürfen keine Termine lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from homebase.calendar_event_changes;
    raise exception 'FEHLER: 301 Nicht angemeldete Besucher dürfen keine einzelnen Tage lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from homebase.finance_entries;
    raise exception 'FEHLER: 322 Nicht angemeldete Besucher dürfen keine Finanzen lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform homebase.set_holiday_region(ha, 'BY');
    raise exception 'FEHLER: 302 Nicht angemeldete Besucher dürfen kein Bundesland einstellen';
  exception when insufficient_privilege then null;
  end;
  begin
    select count(*) into n from storage.objects where bucket_id = 'homebase-files';
    perform pg_temp.pruefe(n = 0, '72 Nicht angemeldete Besucher dürfen keine Bilder sehen');
  exception when insufficient_privilege then null;  -- gar kein Leserecht ist ebenso in Ordnung
  end;
  begin
    insert into storage.objects (bucket_id, name)
      values ('homebase-files', hg::text || '/notizen/' || gen_random_uuid()::text || '.webp');
    raise exception 'FEHLER: 277 Nicht angemeldete Besucher dürfen keine Notizfotos hochladen';
  exception when insufficient_privilege then null;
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

  begin
    perform homebase.accept_invitation(code3, 'anonym');
    raise exception 'FEHLER: 163 Nicht angemeldete Besucher dürfen keine Einladung annehmen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from homebase.household_invitations;
    raise exception 'FEHLER: 164 Nicht angemeldete Besucher dürfen keine Einladungen lesen';
  exception when insufficient_privilege then null;
  end;
  begin
    perform homebase.check_invitation(code3, 'ip:' || repeat('c', 64));
    raise exception 'FEHLER: 165 Nicht angemeldete Besucher dürfen die Funktionen der Serverfunktion nicht aufrufen';
  exception when insufficient_privilege then null;
  end;

  begin
    perform homebase_private.can_listen('homebase:household:' || hr);
    raise exception 'FEHLER: 179 Nicht angemeldete Besucher dürfen die Kanal-Prüfung nicht aufrufen (empfangen nichts)';
  exception when insufficient_privilege then null;
  end;

  begin
    perform homebase.account_deletion_overview();
    raise exception 'FEHLER: 200 Nicht angemeldete Besucher dürfen die Lösch-Übersicht nicht abrufen';
  exception when insufficient_privilege then null;
  end;

  raise notice 'Tests 1 bis 323 bestanden.';
end $$;

-- -----------------------------------------------------------------------------------------------------
-- 0022: Zwei-Faktor-Anmeldung. Eigene Testnutzer F und G, damit nichts von oben mitspielt
-- -----------------------------------------------------------------------------------------------------
reset role;
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'ffffffff-0000-4000-8000-000000000006', 'authenticated', 'authenticated',
  'test-f@homebase.invalid', '{}', '{}', now(), now());

-- als(): Sitzung nur mit Passwort (ohne „aal“, wie oben). als_aal(): Sitzung mit ausdrücklicher Stufe
create function pg_temp.als_aal(uid uuid, stufe text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated', 'aal', stufe)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
grant execute on function pg_temp.als_aal(uuid, text) to authenticated;

do $$
declare
  f  uuid := 'ffffffff-0000-4000-8000-000000000006';
  b  uuid := 'bbbbbbbb-0000-4000-8000-000000000002';
  hf uuid;
  lf uuid := gen_random_uuid();
  mf uuid := gen_random_uuid();
  g  uuid := '99999999-0000-4000-8000-000000000007';
  hg uuid := gen_random_uuid();
  mg uuid;
  code text;
  res jsonb;
  tbl text;
  n  int;
begin
  -- Ohne zweiten Faktor ändert sich nichts
  perform pg_temp.als_aal(f, 'aal1');
  hf := homebase_private.personal_household_id();
  insert into homebase.households (id, name) values (hf, 'Haushalt F');
  insert into homebase.household_members (id, household_id, user_id, role)
    values (homebase_private.personal_membership_id(), hf, f, 'owner');
  insert into homebase.profiles (id, display_name, default_household_id) values (f, 'F', hf);
  insert into homebase.shopping_lists (id, household_id, name) values (lf, hf, 'Liste F');
  insert into storage.objects (bucket_id, name) values ('homebase-files', hf || '/einkauf/' || gen_random_uuid() || '.webp');
  perform pg_temp.pruefe((select count(*) from homebase.shopping_lists) = 1, '324 Ohne zweiten Faktor: Lesen und Anlegen wie bisher');
  perform pg_temp.pruefe((select count(*) from storage.objects where bucket_id = 'homebase-files') = 1, '325 Ohne zweiten Faktor: Fotos wie bisher');
  perform pg_temp.pruefe(homebase_private.can_listen('homebase:household:' || hf), '326 Ohne zweiten Faktor: Signale wie bisher');
  perform homebase.set_display_name(hf, 'F neu');
  perform pg_temp.pruefe((select count(*) from homebase.household_members where display_name = 'F neu') = 1, '327 Ohne zweiten Faktor: Funktionen wie bisher');

  -- Einrichten angefangen, aber nicht bestätigt: niemand sperrt sich aus
  execute 'reset role';
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
    values (mf, f, 'Test-Handy', 'totp', 'unverified', now(), now(), 'nur-ein-test');
  perform pg_temp.als_aal(f, 'aal1');
  perform pg_temp.pruefe((select count(*) from homebase.shopping_lists) = 1, '328 Nicht bestätigter Faktor sperrt nicht aus');

  -- Bestätigt: Nur mit Passwort angemeldet geht nichts mehr, mit klarem Fehler
  execute 'reset role';
  update auth.mfa_factors set status = 'verified' where id = mf;
  perform pg_temp.als_aal(f, 'aal1');
  foreach tbl in array array['households', 'household_members', 'profiles', 'shopping_lists'] loop
    begin
      execute format('select count(*) from homebase.%I', tbl) into n;
      raise exception 'FEHLER: 329 Ohne Code darf % nicht lesbar sein (und nicht still leer)', tbl;
    exception when sqlstate 'PT401' then null;
    end;
  end loop;
  begin
    insert into homebase.shopping_lists (id, household_id, name) values (gen_random_uuid(), hf, 'ohne Code');
    raise exception 'FEHLER: 330 Ohne Code darf nichts angelegt werden';
  exception when sqlstate 'PT401' then null;
  end;
  begin
    update homebase.shopping_lists set name = 'ohne Code' where id = lf;
    raise exception 'FEHLER: 331 Ohne Code darf nichts geändert werden';
  exception when sqlstate 'PT401' then null;
  end;
  begin
    perform homebase.create_household(gen_random_uuid(), 'ohne Code');
    raise exception 'FEHLER: 332 Ohne Code darf keine Funktion laufen';
  exception when sqlstate 'PT401' then null;
  end;
  begin
    perform homebase.account_deletion_overview();
    raise exception 'FEHLER: 333 Ohne Code keine Lösch-Übersicht';
  exception when sqlstate 'PT401' then null;
  end;
  perform pg_temp.pruefe((select count(*) from storage.objects where bucket_id = 'homebase-files') = 0, '334 Ohne Code keine Fotos');
  begin
    insert into storage.objects (bucket_id, name) values ('homebase-files', hf || '/einkauf/' || gen_random_uuid() || '.webp');
    raise exception 'FEHLER: 335 Ohne Code darf kein Foto hochgeladen werden';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.pruefe(not homebase_private.can_listen('homebase:household:' || hf), '336 Ohne Code keine Signale');

  -- Eine Sitzung ganz ohne Angabe der Stufe zählt als „nur Passwort“
  perform pg_temp.als(f);
  perform pg_temp.pruefe(not homebase_private.second_factor_ok(), '337 Fehlende Stufe zählt wie nur Passwort');

  -- Mit Code: alles wie gewohnt
  perform pg_temp.als_aal(f, 'aal2');
  perform pg_temp.pruefe((select name from homebase.shopping_lists where id = lf) = 'Liste F', '338 Mit Code lesbar und unverändert');
  update homebase.shopping_lists set name = 'mit Code' where id = lf;
  perform pg_temp.pruefe((select name from homebase.shopping_lists where id = lf) = 'mit Code', '339 Mit Code änderbar');
  perform homebase.set_display_name(hf, 'F mit Code');
  perform pg_temp.pruefe((select count(*) from storage.objects where bucket_id = 'homebase-files') = 1, '340 Mit Code Fotos');
  perform pg_temp.pruefe(homebase_private.can_listen('homebase:household:' || hf), '341 Mit Code Signale');

  -- Der zweite Faktor von F betrifft niemand anderen, und mit Code sieht F trotzdem nur Eigenes
  perform pg_temp.pruefe((select count(*) from homebase.households where id <> hf) = 0, '342 Auch mit Code nur eigene Haushalte');
  perform pg_temp.als_aal(b, 'aal1');
  perform pg_temp.pruefe((select count(*) from homebase.households) > 0, '343 B ohne zweiten Faktor ist nicht betroffen');

  -- Faktor entfernt (Handy verloren): Passwort genügt wieder
  execute 'reset role';
  delete from auth.mfa_factors where id = mf;
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
    values (gen_random_uuid(), f, 'Ersatzcodes', 'recovery_code', 'verified', now(), now());
  perform pg_temp.als_aal(f, 'aal1');
  perform pg_temp.pruefe((select count(*) from homebase.shopping_lists) = 1, '344 Nach dem Entfernen der Authenticator-App wieder Zugriff (übrige Ersatzcodes sperren nicht), Daten noch da');

  -- Serverfunktionen arbeiten mit der Dienst-Rolle und müssen weiterlaufen, auch wenn F einen zweiten Faktor hat
  execute 'reset role';
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
    values (mf, f, 'Neues Test-Handy', 'totp', 'verified', now(), now(), 'nur-ein-test');
  insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', g, 'authenticated', 'authenticated', 'test-g@homebase.invalid', '{}', '{}', now(), now());
  perform pg_temp.als_aal(f, 'aal2');
  perform homebase.create_household(hg, 'Familie F');
  code := homebase.create_invitation(hg, 'member', 7, null) ->> 'code';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
  res := homebase.check_invitation(code, 'ip:' || repeat('d', 64));
  perform pg_temp.pruefe(res ->> 'household_name' = 'Familie F', '348a homebase-join: Code prüfen klappt weiter');
  res := homebase.join_with_invitation(code, g, 'Gina', 'ip:' || repeat('d', 64));
  perform pg_temp.pruefe((res ->> 'household_id')::uuid = hg, '348b homebase-join: neues Konto wird Mitglied');
  perform pg_temp.als_aal(g, 'aal1');
  perform pg_temp.pruefe((select count(*) from homebase.households where id = hg) = 1, '348c das neue Konto sieht den Haushalt, ohne eigenen zweiten Faktor');

  -- Konto löschen: Übersicht nur mit Code, das Löschen selbst über die Dienst-Rolle
  perform pg_temp.als_aal(f, 'aal2');
  select id into mg from homebase.household_members where household_id = hg and user_id = g;
  perform homebase.set_member_role(mg, 'owner');
  perform pg_temp.pruefe(homebase.account_deletion_overview() is not null, '349a Lösch-Übersicht mit Code');
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
  perform homebase.account_deletion_files(f);
  perform homebase.delete_account(f);
  execute 'reset role';
  perform pg_temp.pruefe(not exists (select 1 from auth.users where id = f) and not exists (select 1 from auth.mfa_factors where user_id = f)
    and not exists (select 1 from homebase.households where id = hf), '349b Konto löschen klappt weiter und entfernt auch den zweiten Faktor');
  perform pg_temp.als_aal(g, 'aal1');
  perform pg_temp.pruefe((select count(*) from homebase.households where id = hg) = 1, '349c der gemeinsame Haushalt bleibt für G');

  -- Vergessen unmöglich: jede Tabelle hat die Regel, jede aufrufbare Funktion die Prüfung (auch künftige)
  execute 'reset role';
  perform pg_temp.pruefe(not exists (
    select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'homebase' and c.relkind = 'r'
      and not exists (select 1 from pg_policies p where p.schemaname = 'homebase' and p.tablename = c.relname
        and p.permissive = 'RESTRICTIVE' and p.cmd = 'ALL' and p.qual like '%require_second_factor%' and p.with_check like '%require_second_factor%')),
    '345 Jede Tabelle in homebase verlangt den zweiten Faktor');
  perform pg_temp.pruefe(not exists (
    select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'homebase' and has_function_privilege('authenticated', p.oid, 'execute')
      and p.prosrc not like '%require_second_factor%'),
    '346 Jede aufrufbare Funktion verlangt den zweiten Faktor');
  perform pg_temp.pruefe(not has_function_privilege('anon', 'homebase_private.second_factor_ok()', 'execute')
    and not has_function_privilege('anon', 'homebase_private.require_second_factor()', 'execute'),
    '347 Nicht angemeldete Besucher dürfen die Prüfung nicht aufrufen');
end $$;

-- -----------------------------------------------------------------------------------------------------
-- 0023: Rezepte und Essensplan. Eigene Testnutzer: H Eigentümer, J Mitglied, K Gast, L fremd
-- -----------------------------------------------------------------------------------------------------
reset role;
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', x.id::uuid, 'authenticated', 'authenticated', x.mail, '{}', '{}', now(), now()
  from (values ('88888888-0000-4000-8000-000000000008', 'test-h@homebase.invalid'),
               ('88888888-0000-4000-8000-000000000009', 'test-j@homebase.invalid'),
               ('88888888-0000-4000-8000-00000000000a', 'test-k@homebase.invalid'),
               ('88888888-0000-4000-8000-00000000000b', 'test-l@homebase.invalid')) as x (id, mail);

do $$
declare
  h  uuid := '88888888-0000-4000-8000-000000000008';
  j  uuid := '88888888-0000-4000-8000-000000000009';
  k  uuid := '88888888-0000-4000-8000-00000000000a';
  l  uuid := '88888888-0000-4000-8000-00000000000b';
  hh uuid := gen_random_uuid();   -- gemeinsamer Haushalt von H, J und K
  hp uuid;                        -- persönlicher Haushalt von H
  im uuid;                        -- Artikel Mehl im gemeinsamen Haushalt (feste ID wie in 0004)
  ip uuid;                        -- Artikel Zucker im persönlichen Haushalt
  rg uuid := gen_random_uuid();   -- gemeinsames Rezept
  rx uuid := gen_random_uuid();   -- gemeinsames Rezept, gelöscht (deleted_at)
  rp uuid := gen_random_uuid();   -- Rezept im persönlichen Haushalt
  zg uuid := gen_random_uuid();   -- Zutat zu rg
  zp uuid := gen_random_uuid();   -- Zutat zu rp
  eg uuid := gen_random_uuid();   -- Essensplan mit Rezept, ohne Tag
  et uuid := gen_random_uuid();   -- Essensplan mit eigenem Text und Tag
  mj uuid;                        -- J's Mitgliedschaft
  mf uuid := gen_random_uuid();   -- zweiter Faktor von J
  bg text;                        -- Rezeptfoto im gemeinsamen Haushalt
  bp text;                        -- Rezeptfoto im persönlichen Haushalt
  code_j text;
  code_k text;
  tbl text;
  sql text;
  res jsonb;
  vorher jsonb;
  n int;
begin
  -- Aufbau: H legt an, J kommt als Mitglied dazu, K als Gast
  perform pg_temp.als(h);
  hp := homebase_private.personal_household_id();
  im := extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989'::uuid, hh::text || ':item:mehl');
  ip := extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989'::uuid, hp::text || ':item:zucker');
  insert into homebase.households (id, name) values (hp, 'Haushalt H');
  insert into homebase.household_members (id, household_id, user_id, role)
    values (homebase_private.personal_membership_id(), hp, h, 'owner');
  perform homebase.create_household(hh, 'Gemeinsam H');
  code_j := homebase.create_invitation(hh, 'member', 7, null) ->> 'code';
  code_k := homebase.create_invitation(hh, 'guest', 7, null) ->> 'code';
  insert into homebase.items (id, household_id, name, name_key) values (im, hh, 'Mehl', 'mehl'), (ip, hp, 'Zucker', 'zucker');
  perform pg_temp.als(j);
  perform homebase.accept_invitation(code_j, 'Jo');
  perform pg_temp.als(k);
  perform homebase.accept_invitation(code_k, 'Kai');

  -- Anlegen und Signale (send_household_signal ist oben im Test durch die Tabelle signale ersetzt)
  execute 'reset role';
  delete from signale;
  perform pg_temp.als(h);
  insert into homebase.recipes (id, household_id, title, servings, minutes, instructions, source_url, tags)
    values (rg, hh, 'Pfannkuchen', 4, 20, E'Rühren.\n\nBacken.', 'https://example.com/rezept', '{Schnell}'),
           (rx, hh, 'Altes Rezept', 2, null, '', null, '{}');
  insert into homebase.recipe_ingredients (id, household_id, recipe_id, item_id, quantity, unit, note, section)
    values (zg, hh, rg, im, 400, 'g', 'gesiebt', 'Für den Teig');
  insert into homebase.meal_plan_entries (id, household_id, recipe_id, servings) values (eg, hh, rg, 4);
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale) = 3
      and (select count(distinct payload ->> 't') from signale where topic = 'homebase:household:' || hh
            and payload ->> 't' in ('recipes', 'recipe_ingredients', 'meal_plan_entries')) = 3,
    '350 Rezept, Zutat und Essensplan senden je Befehl genau ein Signal an den Haushalt');
  delete from signale;
  perform pg_temp.als(h);
  update homebase.recipes set deleted_at = now(), updated_at = pg_temp.z('2100-01-01') where id = rx;
  insert into homebase.recipes (id, household_id, title, servings) values (rp, hp, 'Nur für H', 1);
  insert into homebase.recipe_ingredients (id, household_id, recipe_id, item_id) values (zp, hp, rp, ip);
  insert into homebase.meal_plan_entries (id, household_id, planned_on, slot, title) values (gen_random_uuid(), hp, '2027-01-01', 'lunch', 'Reste');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale where topic = 'homebase:household:' || hh) = 1
      and (select count(*) from signale where topic = 'homebase:household:' || hp) = 3,
    '351 auch das Löschen meldet sich; Persönliches geht nur an den persönlichen Haushalt');

  -- Mitglied J: sieht und ändert Gemeinsames, sieht Persönliches von H nicht
  perform pg_temp.als(j);
  perform pg_temp.pruefe((select count(*) from homebase.recipes) = 2 and (select count(*) from homebase.recipe_ingredients) = 1
      and (select count(*) from homebase.meal_plan_entries) = 1 and not exists (select 1 from homebase.recipes where id = rp),
    '352 ein Mitglied sieht alles Gemeinsame und nichts aus dem persönlichen Haushalt von H');
  update homebase.recipes set title = 'Eierkuchen', created_by = j, household_id = homebase_private.personal_household_id(), updated_at = pg_temp.z('2100-01-02') where id = rg;
  update homebase.recipe_ingredients set quantity = 500, created_by = j, updated_at = pg_temp.z('2100-01-02') where id = zg;
  update homebase.meal_plan_entries set planned_on = '2027-01-02', slot = 'dinner', listed_at = now(), updated_at = pg_temp.z('2100-01-02') where id = eg;
  perform pg_temp.pruefe((select title = 'Eierkuchen' and created_by = h and household_id = hh from homebase.recipes where id = rg)
      and (select quantity = 500 and created_by = h from homebase.recipe_ingredients where id = zg)
      and (select slot = 'dinner' and created_by = h from homebase.meal_plan_entries where id = eg),
    '353 ein Mitglied darf Gemeinsames ändern; Haushalt und Ersteller stehen fest');
  update homebase.recipes set title = 'zu alt', updated_at = pg_temp.z('2100-01-01') where id = rg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and (select title = 'Eierkuchen' from homebase.recipes where id = rg), '354 eine ältere Fassung wird verworfen');
  update homebase.recipes set title = 'gekapert', updated_at = pg_temp.z('2100-02-01') where id = rp;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '355 Rezepte aus dem persönlichen Haushalt von H lassen sich nicht ändern');
  begin
    insert into homebase.recipes (id, household_id, title, servings) values (gen_random_uuid(), hp, 'untergeschoben', 1);
    raise exception 'FEHLER: 356 J darf im persönlichen Haushalt von H nichts anlegen';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into homebase.recipes (id, household_id, title, servings, created_by) values (gen_random_uuid(), hh, 'gefälscht', 1, h);
    raise exception 'FEHLER: 357 J darf kein Rezept im Namen von H anlegen';
  exception when insufficient_privilege then null;
  end;
  insert into homebase.meal_plan_entries (id, household_id, planned_on, slot, title) values (et, hh, '2027-01-03', 'dinner', 'Reste');
  perform pg_temp.pruefe((select created_by = j from homebase.meal_plan_entries where id = et), '358 ein Mitglied darf den Essensplan füllen, auch mit eigenem Text');

  -- „Haben wir immer da“ am Artikel; eine ältere App, die das Feld nicht kennt, löscht es nicht
  update homebase.items set is_staple = true, updated_at = pg_temp.z('2100-01-01') where id = im;
  insert into homebase.items (id, household_id, name, name_key, updated_at) values (im, hh, 'Mehl', 'mehl', pg_temp.z('2100-01-02'))
    on conflict (id) do update set name = excluded.name, updated_at = excluded.updated_at;
  perform pg_temp.pruefe((select is_staple from homebase.items where id = im), '359 „Haben wir immer da“ bleibt, wenn eine ältere App den Artikel speichert');
  insert into homebase.items (id, household_id, name, name_key)
    values (extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989'::uuid, hh::text || ':item:ohne angabe'), hh, 'Ohne Angabe', 'ohne angabe');
  perform pg_temp.pruefe((select is_staple is null from homebase.items where household_id = hh and name_key = 'ohne angabe'), '360 ohne Angabe bleibt das Feld leer');

  -- Verweise bleiben im selben Haushalt, auch für jemanden, der in beiden Haushalten schreiben darf
  perform pg_temp.als(h);
  begin
    insert into homebase.recipe_ingredients (id, household_id, recipe_id, item_id) values (gen_random_uuid(), hh, rg, ip);
    raise exception 'FEHLER: 361 eine Zutat darf nicht auf einen Artikel aus einem anderen Haushalt zeigen';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into homebase.recipe_ingredients (id, household_id, recipe_id, item_id) values (gen_random_uuid(), hh, rp, im);
    raise exception 'FEHLER: 362 eine Zutat darf nicht an einem Rezept aus einem anderen Haushalt hängen';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into homebase.meal_plan_entries (id, household_id, recipe_id, servings) values (gen_random_uuid(), hh, rp, 2);
    raise exception 'FEHLER: 363 der Essensplan darf nicht auf ein Rezept aus einem anderen Haushalt zeigen';
  exception when foreign_key_violation then null;
  end;

  -- Prüfregeln: Ungültiges wird abgelehnt, Gültiges am Rand geht durch
  foreach sql in array array[
    format('insert into homebase.recipes (id, household_id, title, servings) values (gen_random_uuid(), %L, '''', 4)', hh),
    format('insert into homebase.recipes (id, household_id, title, servings) values (gen_random_uuid(), %L, ''x'', 0)', hh),
    format('insert into homebase.recipes (id, household_id, title, servings, source_url) values (gen_random_uuid(), %L, ''x'', 4, ''javascript:alert(1)'')', hh),
    format('insert into homebase.recipes (id, household_id, title, servings, tags) values (gen_random_uuid(), %L, ''x'', 4, array[null]::text[])', hh),
    format('insert into homebase.recipes (id, household_id, title, servings, tags) values (gen_random_uuid(), %L, ''x'', 4, array_fill(''a''::text, array[11]))', hh),
    format('insert into homebase.recipes (id, household_id, title, servings, image_path) values (gen_random_uuid(), %L, ''x'', 4, ''%s/rezepte/%s.webp'')', hh, hp, gen_random_uuid()),
    format('insert into homebase.recipes (id, household_id, title, servings, image_path) values (gen_random_uuid(), %L, ''x'', 4, ''https://example.com/bild.webp'')', hh),
    format('insert into homebase.recipe_ingredients (id, household_id, recipe_id, item_id, quantity) values (gen_random_uuid(), %L, %L, %L, 0)', hh, rg, im),
    format('insert into homebase.recipe_ingredients (id, household_id, recipe_id, item_id, quantity) values (gen_random_uuid(), %L, %L, %L, -5)', hh, rg, im),
    format('insert into homebase.recipe_ingredients (id, household_id, recipe_id, item_id, quantity) values (gen_random_uuid(), %L, %L, %L, 100001)', hh, rg, im),
    format('insert into homebase.recipe_ingredients (id, household_id, recipe_id, item_id, unit) values (gen_random_uuid(), %L, %L, %L, '''')', hh, rg, im),
    format('insert into homebase.meal_plan_entries (id, household_id, recipe_id, title, servings) values (gen_random_uuid(), %L, %L, ''beides'', 4)', hh, rg),
    format('insert into homebase.meal_plan_entries (id, household_id, planned_on, slot) values (gen_random_uuid(), %L, ''2027-01-01'', ''lunch'')', hh),
    format('insert into homebase.meal_plan_entries (id, household_id, recipe_id) values (gen_random_uuid(), %L, %L)', hh, rg),
    format('insert into homebase.meal_plan_entries (id, household_id, planned_on, title) values (gen_random_uuid(), %L, ''2027-01-01'', ''ohne Mahlzeit'')', hh),
    format('insert into homebase.meal_plan_entries (id, household_id, slot, title) values (gen_random_uuid(), %L, ''lunch'', ''ohne Tag'')', hh),
    format('insert into homebase.meal_plan_entries (id, household_id, planned_on, slot, title) values (gen_random_uuid(), %L, ''2027-01-01'', ''nachts'', ''x'')', hh)
  ] loop
    begin
      execute sql;
      raise exception 'FEHLER: 364 diese Eingabe muss abgelehnt werden: %', sql;
    exception when check_violation then null;
    end;
  end loop;
  insert into homebase.recipe_ingredients (id, household_id, recipe_id, item_id, quantity, unit)
    values (gen_random_uuid(), hh, rg, im, null, null), (gen_random_uuid(), hh, rg, im, 1, 'EL'),
           (gen_random_uuid(), hh, rg, im, 1, 'Prise'), (gen_random_uuid(), hh, rg, im, 0.5, 'l');
  perform pg_temp.pruefe((select count(*) from homebase.recipe_ingredients where recipe_id = rg) = 5,
    '365 ohne Menge, 1 EL, 1 Prise und 0,5 l gehen, auch derselbe Artikel mehrmals im Rezept');

  -- Fotos: Ordner „rezepte“
  bg := hh::text || '/rezepte/' || gen_random_uuid()::text || '.webp';
  bp := hp::text || '/rezepte/' || gen_random_uuid()::text || '.webp';
  insert into storage.objects (bucket_id, name) values ('homebase-files', bg), ('homebase-files', bp);
  update homebase.recipes set image_path = bg, updated_at = pg_temp.z('2100-01-03') where id = rg;
  perform pg_temp.pruefe((select image_path = bg from homebase.recipes where id = rg), '366 Rezeptfoto hochladen und merken');
  begin
    insert into storage.objects (bucket_id, name) values ('homebase-files', hh::text || '/rezepte/' || gen_random_uuid()::text || '.pdf');
    raise exception 'FEHLER: 367 nur Bilder, keine anderen Dateien';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.als(j);
  perform pg_temp.pruefe(exists (select 1 from storage.objects where name = bg) and not exists (select 1 from storage.objects where name = bp),
    '368 J sieht das gemeinsame Rezeptfoto, das persönliche von H nicht');

  -- Gast K: liest mit, ändert nichts
  perform pg_temp.als(k);
  perform pg_temp.pruefe((select count(*) from homebase.recipes) = 2 and (select count(*) from homebase.recipe_ingredients) = 5
      and (select count(*) from homebase.meal_plan_entries) = 2 and exists (select 1 from storage.objects where name = bg),
    '369 ein Gast liest Rezepte, Zutaten, Essensplan und Fotos mit');
  foreach tbl in array array['recipes', 'recipe_ingredients', 'meal_plan_entries'] loop
    execute format('update homebase.%I set deleted_at = now(), updated_at = pg_temp.z(''2100-06-01'') where household_id = $1', tbl) using hh;
    get diagnostics n = row_count;
    perform pg_temp.pruefe(n = 0, '370 ein Gast ändert und löscht nichts: ' || tbl);
  end loop;
  foreach sql in array array[
    format('insert into homebase.recipes (id, household_id, title, servings) values (gen_random_uuid(), %L, ''vom Gast'', 4)', hh),
    format('insert into homebase.recipes (id, household_id, title, servings, updated_at) values (%L, %L, ''vom Gast'', 4, pg_temp.z(''2100-06-01''))
              on conflict (id) do update set title = excluded.title, updated_at = excluded.updated_at', rg, hh),
    format('insert into homebase.recipe_ingredients (id, household_id, recipe_id, item_id) values (gen_random_uuid(), %L, %L, %L)', hh, rg, im),
    format('insert into homebase.meal_plan_entries (id, household_id, title) values (gen_random_uuid(), %L, ''vom Gast'')', hh),
    format('insert into storage.objects (bucket_id, name) values (''homebase-files'', ''%s/rezepte/%s.webp'')', hh, gen_random_uuid())
  ] loop
    begin
      execute sql;
      raise exception 'FEHLER: 371 ein Gast darf nichts anlegen: %', sql;
    exception when insufficient_privilege then null;
    end;
  end loop;
  delete from storage.objects where name = bg;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '372 ein Gast löscht keine Rezeptfotos');

  -- Fremde L: sieht nichts, legt nichts an
  perform pg_temp.als(l);
  perform pg_temp.pruefe(not exists (select 1 from homebase.recipes) and not exists (select 1 from homebase.recipe_ingredients)
      and not exists (select 1 from homebase.meal_plan_entries) and not exists (select 1 from storage.objects where name in (bg, bp)),
    '373 ein fremdes Konto sieht weder Rezepte noch Zutaten, Essensplan oder Fotos');
  foreach sql in array array[
    format('insert into homebase.recipes (id, household_id, title, servings) values (gen_random_uuid(), %L, ''fremd'', 4)', hh),
    format('insert into homebase.recipe_ingredients (id, household_id, recipe_id, item_id) values (gen_random_uuid(), %L, %L, %L)', hh, rg, im),
    format('insert into homebase.meal_plan_entries (id, household_id, title) values (gen_random_uuid(), %L, ''fremd'')', hh),
    format('insert into storage.objects (bucket_id, name) values (''homebase-files'', ''%s/rezepte/%s.webp'')', hh, gen_random_uuid())
  ] loop
    begin
      execute sql;
      raise exception 'FEHLER: 374 ein fremdes Konto darf nichts anlegen: %', sql;
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- Endgültig löschen darf niemand, nicht einmal der Eigentümer; Besucher ohne Anmeldung dürfen gar nichts
  foreach tbl in array array['recipes', 'recipe_ingredients', 'meal_plan_entries'] loop
    perform pg_temp.als(h);
    begin
      execute format('delete from homebase.%I where household_id = $1', tbl) using hh;
      raise exception 'FEHLER: 375 endgültiges Löschen muss verboten sein: %', tbl;
    exception when insufficient_privilege then null;
    end;
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    perform set_config('role', 'anon', true);
    begin
      execute format('select count(*) from homebase.%I', tbl) into n;
      raise exception 'FEHLER: 376 nicht angemeldete Besucher dürfen nichts lesen: %', tbl;
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- Zweiter Faktor: J hat einen, ist aber nur mit Passwort angemeldet
  execute 'reset role';
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
    values (mf, j, 'Test-Handy J', 'totp', 'verified', now(), now(), 'nur-ein-test');
  perform pg_temp.als_aal(j, 'aal1');
  foreach tbl in array array['recipes', 'recipe_ingredients', 'meal_plan_entries'] loop
    begin
      execute format('select count(*) from homebase.%I', tbl) into n;
      raise exception 'FEHLER: 377 ohne Code darf % nicht lesbar sein', tbl;
    exception when sqlstate 'PT401' then null;
    end;
  end loop;
  begin
    insert into homebase.recipes (id, household_id, title, servings) values (gen_random_uuid(), hh, 'ohne Code', 4);
    raise exception 'FEHLER: 377b ohne Code darf kein Rezept angelegt werden';
  exception when sqlstate 'PT401' then null;
  end;
  perform pg_temp.als_aal(j, 'aal2');
  perform pg_temp.pruefe((select count(*) from homebase.recipes) = 2, '378 mit Code sind die Rezepte wieder da');

  -- Konto löschen: H geht, J ist inzwischen auch Eigentümer
  perform pg_temp.als(h);
  select id into mj from homebase.household_members where household_id = hh and user_id = j;
  perform homebase.set_member_role(mj, 'owner');
  execute 'reset role';
  vorher := pg_temp.abdruck(array[hh, hp], h);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
  res := homebase.account_deletion_files(h);
  perform pg_temp.pruefe(res ? bp and not res ? bg and jsonb_array_length(res) = 1, '379 auf der Löschliste steht nur das Rezeptfoto aus dem persönlichen Haushalt');
  perform homebase.delete_account(h);
  execute 'reset role';
  set constraints all immediate;
  set constraints all deferred;
  perform pg_temp.pruefe(not exists (select 1 from auth.users where id = h)
      and not exists (select 1 from homebase.recipes where household_id = hp)
      and not exists (select 1 from homebase.recipe_ingredients where household_id = hp)
      and not exists (select 1 from homebase.meal_plan_entries where household_id = hp),
    '380 der persönliche Haushalt ist samt Rezepten, Zutaten und Essensplan weg');
  perform pg_temp.pruefe((select count(*) from homebase.recipes where household_id = hh and created_by = j) = 2
      and (select count(*) from homebase.recipe_ingredients where household_id = hh and created_by = j) = 5
      and (select count(*) from homebase.meal_plan_entries where household_id = hh and created_by = j) = 2
      and (select title = 'Eierkuchen' and image_path = bg from homebase.recipes where id = rg),
    '381 Gemeinsames bleibt unverändert und gehört jetzt J');
  perform pg_temp.pruefe(pg_temp.abdruck(array[hh, hp], h) = vorher, '382 alle anderen Haushalte, Konten und Dateien sind unverändert');

  -- Haushalt löschen: Die Serverfunktion bekommt alle Fotos genannt, aber erst danach und nur für den Eigentümer
  bp := hh::text || '/privat/' || j::text || '/' || gen_random_uuid()::text || '.webp';
  insert into storage.objects (bucket_id, name) values ('homebase-files', bp);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
  begin
    perform homebase.household_deletion_files(hh, j);
    raise exception 'FEHLER: 383 solange der Haushalt besteht, darf es keine Löschliste geben';
  exception when insufficient_privilege then
    if sqlerrm <> 'not_allowed' then raise; end if;
  end;
  perform pg_temp.als_aal(j, 'aal2');
  perform homebase.delete_household(hh);
  begin
    perform homebase.household_deletion_files(hh, j);
    raise exception 'FEHLER: 384 die Löschliste darf nur die Serverfunktion abrufen';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  select count(*) into n from storage.objects where name like hh::text || '/%';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
  res := homebase.household_deletion_files(hh, j);
  perform pg_temp.pruefe(n = 2 and res ? bg and res ? bp and jsonb_array_length(res) = 2,
    '385 nach dem Löschen stehen Rezeptfoto und privates Notizfoto auf der Liste, sonst nichts');
  foreach sql in array array[k::text, l::text] loop
    begin
      perform homebase.household_deletion_files(hh, sql::uuid);
      raise exception 'FEHLER: 386 Gast und fremdes Konto bekommen keine Löschliste';
    exception when insufficient_privilege then
      if sqlerrm <> 'not_allowed' then raise; end if;
    end;
  end loop;
  -- Wer als Eigentümer schon früher ausgeschieden ist, ebenfalls nicht
  execute 'reset role';
  update homebase.household_members set role = 'owner', deleted_at = now() - interval '1 day', updated_at = pg_temp.z('2100-01-01')
   where household_id = hh and user_id = k;
  perform pg_temp.pruefe((select role = 'owner' and deleted_at < now() from homebase.household_members where household_id = hh and user_id = k),
    '386b Aufbau: K gilt als früherer Eigentümer');
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
  begin
    perform homebase.household_deletion_files(hh, k);
    raise exception 'FEHLER: 386c frühere Eigentümer bekommen keine Löschliste';
  exception when insufficient_privilege then
    if sqlerrm <> 'not_allowed' then raise; end if;
  end;
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from storage.objects where name like hh::text || '/%') = n
      and (select count(*) from homebase.recipes where household_id = hh) = 2,
    '387 das Abfragen der Liste ändert nichts');
end $$;

-- -----------------------------------------------------------------------------------------------------
-- 0024: Einladungen Ausgeschiedener, Änderungszeit, Größe der Einstellungen. Eigene Testnutzer: M, N, O
-- -----------------------------------------------------------------------------------------------------
reset role;
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', x.id::uuid, 'authenticated', 'authenticated', x.mail, '{}', '{}', now(), now()
  from (values ('99999999-0000-4000-8000-00000000000c', 'test-m@homebase.invalid'),
               ('99999999-0000-4000-8000-00000000000d', 'test-n@homebase.invalid'),
               ('99999999-0000-4000-8000-00000000000e', 'test-o@homebase.invalid')) as x (id, mail);

do $$
declare
  m  uuid := '99999999-0000-4000-8000-00000000000c';
  n  uuid := '99999999-0000-4000-8000-00000000000d';
  o  uuid := '99999999-0000-4000-8000-00000000000e';
  hm uuid := gen_random_uuid();   -- gemeinsamer Haushalt von M und N
  h2 uuid := gen_random_uuid();   -- zweiter gemeinsamer Haushalt
  mn uuid;                        -- N's Mitgliedschaft in hm
  li uuid := gen_random_uuid();
  l2 uuid := gen_random_uuid();
  cm text;                        -- Codes von M und N
  cn text;
  c2 text;
  res jsonb;
begin
  perform pg_temp.als(m);
  perform homebase.create_household(hm, 'Gemeinsam M');
  perform homebase.create_household(h2, 'Zweiter M');
  c2 := homebase.create_invitation(h2, 'member', 7, null) ->> 'code';
  cn := homebase.create_invitation(hm, 'member', 7, null) ->> 'code';
  cm := homebase.create_invitation(hm, 'member', 7, 'von M') ->> 'code';
  perform pg_temp.als(n);
  perform homebase.accept_invitation(cn, 'Robin');
  perform homebase.accept_invitation(c2, 'Robin');
  perform pg_temp.als(m);
  select id into mn from homebase.household_members where household_id = hm and user_id = n;
  perform homebase.set_member_role(mn, 'owner');
  perform homebase.set_member_role((select id from homebase.household_members where household_id = h2 and user_id = n), 'owner');

  -- Herabstufen
  perform pg_temp.als(n);
  cn := homebase.create_invitation(hm, 'member', 7, 'von N') ->> 'code';
  c2 := homebase.create_invitation(h2, 'member', 7, 'von N') ->> 'code';
  perform homebase.set_display_name(hm, 'Robin N');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from homebase.household_invitations where created_by = n and revoked_at is null) = 2,
    '388 andere Änderungen an der Mitgliedschaft ziehen nichts zurück');
  perform pg_temp.als(m);
  perform homebase.set_member_role(mn, 'member');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from homebase.household_invitations where created_by = n and household_id = hm and revoked_at is null) = 0
      and (select count(*) from homebase.household_invitations where created_by = n and household_id = h2 and revoked_at is null) = 1
      and (select count(*) from homebase.household_invitations where created_by = m and household_id = hm and used_at is null and revoked_at is null) = 1,
    '389 Herabstufen zieht nur die Einladungen dieser Person in diesem Haushalt zurück');
  perform pg_temp.als(o);
  res := homebase.accept_invitation(cn, 'Alex');
  perform pg_temp.pruefe(res ->> 'error' = 'invalid_code', '390 der zurückgezogene Code funktioniert nicht mehr');

  -- Entfernen: Wer entfernt wurde, kommt mit einem eigenen Code nicht zurück
  perform pg_temp.als(m);
  perform homebase.set_member_role(mn, 'owner');
  perform pg_temp.als(n);
  cn := homebase.create_invitation(hm, 'member', 7, null) ->> 'code';
  perform pg_temp.als(m);
  perform homebase.remove_member(mn);
  perform pg_temp.als(n);
  res := homebase.accept_invitation(cn, 'Robin');
  perform pg_temp.pruefe(res ->> 'error' = 'invalid_code' and not homebase_private.is_household_member(hm),
    '391 entfernt: der vorher erstellte eigene Code bringt niemanden zurück');
  begin
    perform homebase.create_invitation(hm, 'member', 7, null);
    raise exception 'FEHLER: 392 Entfernte können keine Einladung mehr erstellen';
  exception when insufficient_privilege then
    if sqlerrm <> 'not_owner' then raise; end if;
  end;

  -- Austreten
  perform homebase.leave_household(h2);
  perform pg_temp.als(o);
  res := homebase.accept_invitation(c2, 'Alex');
  perform pg_temp.pruefe(res ->> 'error' = 'invalid_code', '393 ausgetreten: der vorher erstellte Code funktioniert nicht mehr');
  res := homebase.accept_invitation(cm, 'Alex');
  perform pg_temp.pruefe(res ->> 'error' is null and homebase_private.is_household_member(hm), '394 Einladungen der anderen gelten weiter');
  begin
    perform homebase_private.revoke_open_invitations();
    raise exception 'FEHLER: 395 die Trigger-Funktion darf niemand direkt aufrufen';
  exception when insufficient_privilege then null;
  end;

  -- Änderungszeit: gekürzt statt abgelehnt, andere bleiben handlungsfähig
  insert into homebase.shopping_lists (id, household_id, name, updated_at) values (li, hm, 'Eins', '2099-01-01'), (l2, hm, 'Zwei', 'infinity');
  perform pg_temp.pruefe((select bool_and(updated_at = now() + interval '1 day') and count(*) = 2 from homebase.shopping_lists where id in (li, l2)),
    '396 beim Anlegen wird eine Zeit in ferner Zukunft auf einen Tag gekürzt');
  update homebase.shopping_lists set name = 'Eingefroren', updated_at = '9999-12-31' where id = li;
  perform pg_temp.als(m);
  update homebase.shopping_lists set name = 'Wieder frei', updated_at = now() + interval '2 days' where id = li;
  perform pg_temp.pruefe((select name = 'Wieder frei' and updated_at = now() + interval '1 day' from homebase.shopping_lists where id = li),
    '397 ein Mitglied kann einen gemeinsamen Eintrag nicht für andere sperren');
  update homebase.shopping_lists set name = 'zu alt', updated_at = now() where id = li;
  perform pg_temp.pruefe((select name = 'Wieder frei' from homebase.shopping_lists where id = li), '398 ältere Änderungen verlieren weiterhin');

  -- Größe der Einstellungen
  insert into homebase.profiles (id, settings) values (m, jsonb_build_object('text', repeat('x', 60000)));
  perform pg_temp.pruefe((select octet_length(settings::text) > 60000 from homebase.profiles where id = m), '399 normale Größen gehen weiter');
  begin
    update homebase.profiles set settings = jsonb_build_object('text', repeat('x', 70000)), updated_at = pg_temp.z('2100-01-01') where id = m;
    raise exception 'FEHLER: 400 riesige Einstellungen werden abgelehnt';
  exception when check_violation then null;
  end;
  execute 'reset role';
end $$;

-- -----------------------------------------------------------------------------------------------------
-- 0025: Wochendienst. Eigene Testnutzer P (Eigentümerin), Q (Mitglied), R (Gast) und S (fremd)
-- -----------------------------------------------------------------------------------------------------
reset role;
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('77777777-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  'test-dienst-' || n || '@homebase.invalid', '{}', '{}', now(), now() from generate_series(1, 4) n;

do $$
declare
  p  uuid := '77777777-0000-4000-8000-000000000001';
  q  uuid := '77777777-0000-4000-8000-000000000002';
  r  uuid := '77777777-0000-4000-8000-000000000003';
  s  uuid := '77777777-0000-4000-8000-000000000004';
  h  uuid := gen_random_uuid();
  hs uuid := gen_random_uuid();   -- Haushalt von S
  mp uuid; mq uuid; mr uuid; ms uuid;
  cq text; cr text;
  n  int;
  v  jsonb;
begin
  perform pg_temp.als(p);
  perform homebase.create_household(h, 'Dienst');
  select id into mp from homebase.household_members where household_id = h and user_id = p;
  cq := homebase.create_invitation(h, 'member', 7, null) ->> 'code';
  cr := homebase.create_invitation(h, 'guest', 7, null) ->> 'code';
  perform pg_temp.als(q);
  perform homebase.accept_invitation(cq, 'Kim');
  perform pg_temp.als(r);
  perform homebase.accept_invitation(cr, 'Robin');
  perform pg_temp.als(s);
  perform homebase.create_household(hs, 'Fremd');
  select id into ms from homebase.household_members where household_id = hs and user_id = s;
  execute 'reset role';
  select id into mq from homebase.household_members where household_id = h and user_id = q;
  select id into mr from homebase.household_members where household_id = h and user_id = r;

  -- Anlegen: ein Mitglied darf, doppelte und fremde Mitgliedschaften fallen weg, die Reihenfolge bleibt
  perform pg_temp.als(q);
  begin
    insert into homebase.cleaning_duty (id, household_id, members, starts_on, created_by) values (h, h, array[mq, mp], '2026-12-28', p);
    raise exception 'FEHLER: 401a niemand legt etwas im Namen anderer an';
  exception when insufficient_privilege then null;
  end;
  insert into homebase.cleaning_duty (id, household_id, members, starts_on) values (h, h, array[mq, ms, mp, mq], '2026-12-28');
  perform pg_temp.pruefe((select members = array[mq, mp] and active and created_by = q from homebase.cleaning_duty where id = h),
    '401 ein Mitglied schaltet den Wochendienst ein; Fremde und Doppelte fallen weg, die Reihenfolge bleibt');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from signale where topic = 'homebase:household:' || h and payload ->> 't' = 'cleaning_duty') = 1,
    '402 die Änderung meldet sich bei den anderen Geräten');

  perform pg_temp.als(p);
  update homebase.cleaning_duty set members = array[mp, mq], household_id = hs, created_by = p, updated_at = pg_temp.z('2100-01-02') where id = h;
  perform pg_temp.pruefe((select members = array[mp, mq] and household_id = h and created_by = q from homebase.cleaning_duty where id = h),
    '403 andere Mitglieder dürfen ändern, Haushalt und Ersteller stehen fest');
  -- So lädt die App hoch: Upsert auf die vorhandene Zeile, auch wenn jemand anderes sie angelegt hat
  insert into homebase.cleaning_duty (id, household_id, active, members, starts_on, updated_at) values (h, h, true, array[mp, mq], '2026-12-21', pg_temp.z('2100-01-02') + interval '1 millisecond')
    on conflict (id) do update set active = excluded.active, members = excluded.members, starts_on = excluded.starts_on, updated_at = excluded.updated_at;
  perform pg_temp.pruefe((select starts_on = '2026-12-21' and created_by = q from homebase.cleaning_duty where id = h), '403a auch der Upload eines anderen Mitglieds kommt an');
  update homebase.cleaning_duty set active = false, updated_at = pg_temp.z('2100-01-01') where id = h;
  perform pg_temp.pruefe((select active from homebase.cleaning_duty where id = h), '404 ältere Änderungen verlieren');

  -- Unpassendes
  begin
    insert into homebase.cleaning_duty (id, household_id, members, starts_on) values (gen_random_uuid(), h, array[mp, mq], '2026-12-28');
    raise exception 'FEHLER: 405 nur eine Zeile je Haushalt';
  exception when check_violation then null;
  end;
  begin
    update homebase.cleaning_duty set starts_on = '2026-12-29', updated_at = pg_temp.z('2100-01-03') where id = h;
    raise exception 'FEHLER: 406 die Woche beginnt am Montag';
  exception when check_violation then null;
  end;
  begin
    update homebase.cleaning_duty set members = array[ms], updated_at = pg_temp.z('2100-01-03') where id = h;
    raise exception 'FEHLER: 407 ohne jemanden aus dem Haushalt geht es nicht';
  exception when check_violation then null;
  end;
  begin
    delete from homebase.cleaning_duty where id = h;
    raise exception 'FEHLER: 408 endgültig löschen darf niemand';
  exception when insufficient_privilege then null;
  end;

  -- Gast: sehen ja, ändern nein
  perform pg_temp.als(r);
  update homebase.cleaning_duty set active = false, updated_at = pg_temp.z('2100-01-04') where id = h;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and (select active from homebase.cleaning_duty where id = h), '409 ein Gast sieht den Wochendienst, ändert ihn aber nicht');

  -- Fremde
  perform pg_temp.als(s);
  update homebase.cleaning_duty set active = false, updated_at = pg_temp.z('2100-01-04') where id = h;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and not exists (select 1 from homebase.cleaning_duty), '410 Fremde sehen und ändern nichts');
  begin
    insert into homebase.cleaning_duty (id, household_id, members, starts_on) values (h, h, array[mp], '2026-12-28')
      on conflict (id) do update set active = false, updated_at = excluded.updated_at;
    raise exception 'FEHLER: 411 Fremde schreiben nicht in den Haushalt';
  exception when insufficient_privilege or check_violation then null;
  end;

  -- Gast kann auch nichts anlegen (im Haushalt von S gibt es noch keine Zeile)
  execute 'reset role';
  insert into homebase.household_members (id, household_id, user_id, role, created_by) values (gen_random_uuid(), hs, r, 'guest', s);
  perform pg_temp.als(r);
  begin
    insert into homebase.cleaning_duty (id, household_id, members, starts_on) values (hs, hs, array[ms], '2026-12-28');
    raise exception 'FEHLER: 412 ein Gast schaltet den Wochendienst nicht ein';
  exception when insufficient_privilege then null;
  end;

  -- Ohne Anmeldung
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
  begin
    perform 1 from homebase.cleaning_duty;
    raise exception 'FEHLER: 413 nicht angemeldete Besucher lesen nichts';
  exception when insufficient_privilege then null;
  end;

  -- Zweiter Faktor
  execute 'reset role';
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
    values (gen_random_uuid(), p, 'Test-Handy', 'totp', 'verified', now(), now(), 'nur-ein-test');
  perform pg_temp.als_aal(p, 'aal1');
  begin
    perform 1 from homebase.cleaning_duty;
    raise exception 'FEHLER: 414 ohne den zweiten Faktor bleibt auch der Wochendienst zu';
  exception when sqlstate 'PT401' then null;
  end;
  perform pg_temp.als_aal(p, 'aal2');
  perform pg_temp.pruefe((select count(*) from homebase.cleaning_duty) = 1, '415 mit zweitem Faktor wie gewohnt');

  -- Austritt: Der Platz bleibt stehen, damit sich die Wochen der anderen nicht verschieben
  perform pg_temp.als(q);
  perform homebase.leave_household(h);
  perform pg_temp.pruefe(not exists (select 1 from homebase.cleaning_duty), '416 wer ausgetreten ist, sieht den Wochendienst nicht mehr');
  perform pg_temp.als_aal(p, 'aal2');
  update homebase.cleaning_duty set active = true, updated_at = pg_temp.z('2100-01-05') where id = h;
  perform pg_temp.pruefe((select members = array[mp, mq] from homebase.cleaning_duty where id = h), '417 der Platz einer ausgetretenen Person bleibt stehen');

  -- Konto löschen: Die Einstellung bleibt und geht an die Eigentümerin über, alle anderen Haushalte bleiben gleich
  execute 'reset role';
  v := pg_temp.abdruck(array[h], q);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform homebase_private.delete_account(q);
  perform pg_temp.pruefe(not exists (select 1 from auth.users where id = q)
      and (select created_by = p and members = array[mp, mq] and active from homebase.cleaning_duty where id = h),
    '418 Konto gelöscht: Der Wochendienst bleibt und gehört der Eigentümerin');
  perform pg_temp.pruefe(v = pg_temp.abdruck(array[h], q), '419 dabei ändert sich in keinem anderen Haushalt etwas');
  perform set_config('request.jwt.claims', '', true);
end $$;

-- -----------------------------------------------------------------------------------------------------
-- 0026: Farben und Aufnahmen in Notizen. Eigene Testnutzer P (Eigentümerin), Q (Mitglied), R (Gast) und S (fremd)
-- -----------------------------------------------------------------------------------------------------
reset role;
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('88888888-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  'test-klang-' || n || '@homebase.invalid', '{}', '{}', now(), now() from generate_series(1, 4) n;

do $$
declare
  p  uuid := '88888888-0000-4000-8000-000000000001';
  q  uuid := '88888888-0000-4000-8000-000000000002';
  r  uuid := '88888888-0000-4000-8000-000000000003';
  s  uuid := '88888888-0000-4000-8000-000000000004';
  h  uuid := gen_random_uuid();
  g  uuid := gen_random_uuid();   -- gemeinsame Notiz von P
  x  uuid := gen_random_uuid();   -- private Notiz von P
  m  uuid := gen_random_uuid();   -- Notiz, die P vor dem ersten Hochladen privat gestellt hat
  gg text; gw text; pp text; pq text;  -- gemeinsame Aufnahmen (m4a, webm), private von P und Q
  cq text; cr text;
  f  text;
  n  int;
  v  jsonb;
begin
  perform pg_temp.als(p);
  perform homebase.create_household(h, 'Klang');
  cq := homebase.create_invitation(h, 'member', 7, null) ->> 'code';
  cr := homebase.create_invitation(h, 'guest', 7, null) ->> 'code';
  perform pg_temp.als(q);
  perform homebase.accept_invitation(cq, 'Kim');
  perform pg_temp.als(r);
  perform homebase.accept_invitation(cr, 'Robin');

  -- ---------------------------------------------------------------- Farbe
  perform pg_temp.als(p);
  insert into homebase.notes (id, household_id, title, visibility) values (g, h, 'Gemeinsam', 'household'), (x, h, 'Privat', 'private');
  perform pg_temp.pruefe((select count(*) from homebase.notes where id in (g, x) and color is null) = 2, '420 ohne Angabe hat eine Notiz keine Farbe');
  foreach f in array array['rot', 'orange', 'gelb', 'gruen', 'blau', 'lila', '#1a2b3c', '#ffffff', null] loop
    update homebase.notes set color = f, updated_at = updated_at + interval '1 second' where id = x;
    perform pg_temp.pruefe((select color is not distinct from f from homebase.notes where id = x), '421 gültige Farbe wird gespeichert');
  end loop;
  foreach f in array array['', 'grau', 'Rot', '#fff', '#1A2B3C', '#12345g', '#1234567', '1a2b3c', '#1a2b3c' || chr(10), 'red;--', 'url(x)', 'var(--card)'] loop
    begin
      update homebase.notes set color = f, updated_at = updated_at + interval '1 second' where id = x;
      raise exception 'FEHLER: 422 ungültige Farbe muss abgelehnt werden: %', f;
    exception when check_violation then null;
    end;
  end loop;
  update homebase.notes set color = 'blau', updated_at = pg_temp.z('2100-01-01') where id in (g, x);

  -- Eine alte App kennt die Spalte nicht: Ihr Upload lässt die Farbe stehen
  insert into homebase.notes (id, household_id, title, updated_at) values (g, h, 'Gemeinsam 2', pg_temp.z('2100-01-02'))
    on conflict (id) do update set title = excluded.title, updated_at = excluded.updated_at;
  perform pg_temp.pruefe((select title = 'Gemeinsam 2' and color = 'blau' from homebase.notes where id = g), '423 ein Gerät mit alter App löscht keine Farbe');

  -- Vor dem ersten Hochladen privat gestellt: Auch die Farbe erfährt niemand
  insert into homebase.notes (id, household_id, title, color, moved_to_private, deleted_at) values (m, h, 'Geheim', 'rot', true, now());
  perform pg_temp.pruefe((select color is null and title = '–' from homebase.notes where id = m), '424 eine gleich privat gestellte Notiz verrät ihre Farbe nicht');

  perform pg_temp.als(q);
  update homebase.notes set color = '#112233', updated_at = pg_temp.z('2100-01-03') where id in (g, x);
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 1 and (select color = '#112233' from homebase.notes where id = g) and not exists (select 1 from homebase.notes where id = x),
    '425 Mitglieder färben gemeinsame Notizen, private sehen sie nicht');
  perform pg_temp.als(r);
  update homebase.notes set color = 'rot', updated_at = pg_temp.z('2100-01-04') where id = g;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0 and (select color = '#112233' from homebase.notes where id = g), '426 ein Gast sieht die Farbe, ändert sie aber nicht');

  -- ---------------------------------------------------------------- Aufnahmen
  gg := h::text || '/notizen/' || gen_random_uuid()::text || '.m4a';
  gw := h::text || '/notizen/' || gen_random_uuid()::text || '.webm';
  pp := h::text || '/privat/' || p::text || '/' || gen_random_uuid()::text || '.m4a';
  pq := h::text || '/privat/' || q::text || '/' || gen_random_uuid()::text || '.webm';
  perform pg_temp.als(p);
  insert into storage.objects (bucket_id, name) values ('homebase-files', gg), ('homebase-files', gw), ('homebase-files', pp);
  perform pg_temp.pruefe((select count(*) from storage.objects where name in (gg, gw, pp)) = 3, '427 Aufnahmen gehen in den gemeinsamen und den eigenen Ordner');
  -- Überall sonst bleibt es bei Bildern, und andere Audio-Endungen gibt es nicht
  foreach f in array array[
    h::text || '/einkauf/' || gen_random_uuid()::text || '.m4a',
    h::text || '/vorrat/' || gen_random_uuid()::text || '.webm',
    h::text || '/rezepte/' || gen_random_uuid()::text || '.m4a',
    h::text || '/notizen/' || gen_random_uuid()::text || '.mp3',
    h::text || '/notizen/' || gen_random_uuid()::text || '.M4A',
    h::text || '/notizen/' || gen_random_uuid()::text || '.m4a.html',
    h::text || '/privat/' || q::text || '/' || gen_random_uuid()::text || '.m4a'] loop
    begin
      insert into storage.objects (bucket_id, name) values ('homebase-files', f);
      raise exception 'FEHLER: 428 Aufnahme am falschen Platz muss abgelehnt werden: %', f;
    exception when insufficient_privilege then null;
    end;
  end loop;
  update storage.objects set name = h::text || '/notizen/' || gen_random_uuid()::text || '.m4a' where name = pp;
  get diagnostics n = row_count;
  perform pg_temp.pruefe(n = 0, '429 eine private Aufnahme lässt sich nicht ins Gemeinsame verschieben');

  perform pg_temp.als(q);
  insert into storage.objects (bucket_id, name) values ('homebase-files', pq);
  perform pg_temp.pruefe((select array_agg(name order by name) from storage.objects where name in (gg, gw, pp, pq))
      = (select array_agg(y order by y) from unnest(array[gg, gw, pq]) y), '430 ein Mitglied hört Gemeinsames und Eigenes, nicht das Private anderer');
  -- Der Speicher verbietet Löschen per SQL grundsätzlich; hier zählt, dass die Regel fremdes Privates gar nicht erst findet
  perform pg_temp.pruefe(homebase_private.note_file_owner(pp) = p and homebase_private.note_file_owner(gg) is null, '431 wem eine Aufnahme gehört, steht im Pfad');

  perform pg_temp.als(r);
  perform pg_temp.pruefe((select count(*) from storage.objects where name in (gg, gw, pp, pq)) = 2, '432 ein Gast hört nur die gemeinsamen Aufnahmen');
  foreach f in array array[h::text || '/notizen/', h::text || '/privat/' || r::text || '/'] loop
    begin
      insert into storage.objects (bucket_id, name) values ('homebase-files', f || gen_random_uuid()::text || '.m4a');
      raise exception 'FEHLER: 433 ein Gast nimmt nichts auf: %', f;
    exception when insufficient_privilege then null;
    end;
  end loop;

  perform pg_temp.als(s);
  perform pg_temp.pruefe(not exists (select 1 from storage.objects where name in (gg, gw, pp, pq)) and not exists (select 1 from homebase.notes where household_id = h),
    '434 Fremde sehen weder Aufnahmen noch Notizen');
  begin
    insert into storage.objects (bucket_id, name) values ('homebase-files', h::text || '/notizen/' || gen_random_uuid()::text || '.m4a');
    raise exception 'FEHLER: 435 Fremde legen keine Aufnahme ab';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
  perform pg_temp.pruefe(not exists (select 1 from storage.objects where name in (gg, gw, pp, pq)), '436 ohne Anmeldung ist nichts zu hören');

  -- Zweiter Faktor
  execute 'reset role';
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
    values (gen_random_uuid(), p, 'Test-Handy', 'totp', 'verified', now(), now(), 'nur-ein-test');
  perform pg_temp.als_aal(p, 'aal1');
  begin
    n := (select count(*) from storage.objects where name in (gg, gw, pp));
  exception when sqlstate 'PT401' then n := 0;
  end;
  perform pg_temp.pruefe(n = 0, '437 ohne den zweiten Faktor bleiben Aufnahmen zu');
  perform pg_temp.als_aal(p, 'aal2');
  perform pg_temp.pruefe((select count(*) from storage.objects where name in (gg, gw, pp)) = 3, '438 mit zweitem Faktor wie gewohnt');

  -- Konto löschen: Die private Aufnahme steht auf der Löschliste, Gemeinsames bleibt mit seiner Farbe
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  v := homebase_private.account_deletion_files(q);
  perform pg_temp.pruefe(v ? pq and not v ? gg and not v ? gw and not v ? pp, '439 beim Konto-Löschen kommt nur die eigene private Aufnahme auf die Löschliste');
  v := pg_temp.abdruck(array[h], q);
  perform homebase_private.delete_account(q);
  perform pg_temp.pruefe((select color = '#112233' from homebase.notes where id = g) and v = pg_temp.abdruck(array[h], q),
    '440 danach hat die gemeinsame Notiz ihre Farbe noch, und kein anderer Haushalt ist verändert');

  -- Größe: Bilder bis 2 MB, Aufnahmen bis zur Grenze des Buckets
  perform pg_temp.als_aal(p, 'aal2');
  insert into storage.objects (bucket_id, name, metadata) values
    ('homebase-files', h::text || '/notizen/' || gen_random_uuid()::text || '.webp', '{"size": 2097152, "mimetype": "image/webp"}'),
    ('homebase-files', h::text || '/notizen/' || gen_random_uuid()::text || '.m4a', '{"size": 5242880, "mimetype": "audio/mp4"}'),
    ('homebase-files', h::text || '/notizen/' || gen_random_uuid()::text || '.webm', '{"size": 5242880, "mimetype": "audio/webm"}'),
    ('homebase-files', h::text || '/notizen/' || gen_random_uuid()::text || '.webp', '{"contentLength": 2097900, "mimetype": "image/webp"}');
  perform pg_temp.pruefe((select count(*) from storage.objects where name like h::text || '/%' and metadata is not null) = 4,
    '441 Bilder bis 2 MB und Aufnahmen bis 5 MB gehen, die Prüfung vor dem Hochladen auch');
  foreach f in array array['einkauf .webp image/webp', 'vorrat .jpg image/jpeg', 'rezepte .png image/png', 'notizen .webp image/webp',
    'notizen .webp audio/webm', 'notizen .m4a image/png', 'notizen .webm '] loop
    begin
      insert into storage.objects (bucket_id, name, metadata) values ('homebase-files',
        h::text || '/' || split_part(f, ' ', 1) || '/' || gen_random_uuid()::text || split_part(f, ' ', 2),
        jsonb_build_object('size', 2097153, 'mimetype', nullif(split_part(f, ' ', 3), '')));
      raise exception 'FEHLER: 442 über 2 MB nur Aufnahmen: %', f;
    exception when insufficient_privilege then null;
    end;
  end loop;
  perform set_config('storage.operation', 'storage.object.sign_upload_url', true);
  begin
    insert into storage.objects (bucket_id, name) values ('homebase-files', h::text || '/notizen/' || gen_random_uuid()::text || '.webp');
    raise exception 'FEHLER: 443 kein Upload-Link, der die Größe umgeht';
  exception when insufficient_privilege then null;
  end;
  perform set_config('storage.operation', 'storage.object.upload', true);
  insert into storage.objects (bucket_id, name) values ('homebase-files', h::text || '/notizen/' || gen_random_uuid()::text || '.webp');
  perform set_config('storage.operation', '', true);
  execute 'reset role';
  perform pg_temp.pruefe((select permissive = 'RESTRICTIVE' and cmd = 'INSERT' from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'homebase-files: Bilder bis 2 MB (zusätzlich)'), '444 die Regel schränkt nur ein, sie erlaubt nichts');
  perform set_config('request.jwt.claims', '', true);
end $$;

-- -----------------------------------------------------------------------------------------------------
-- 0027: Rezepte von einem Link holen und Video-Link. Eigene Testnutzer P (Eigentümerin), Q (Mitglied), R (Gast) und S (fremd)
-- -----------------------------------------------------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('27272727-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  'test-import-' || n || '@homebase.invalid', '{}', '{}', now(), now() from generate_series(1, 4) n;

do $$
declare
  p  uuid := '27272727-0000-4000-8000-000000000001';
  q  uuid := '27272727-0000-4000-8000-000000000002';
  r  uuid := '27272727-0000-4000-8000-000000000003';
  s  uuid := '27272727-0000-4000-8000-000000000004';
  h  uuid := gen_random_uuid();
  h2 uuid := gen_random_uuid();
  h3 uuid := gen_random_uuid();
  g  uuid := gen_random_uuid();
  cq text; cr text; f text; u uuid;
  v  jsonb;
begin
  perform pg_temp.als(p);
  perform homebase.create_household(h, 'Kueche');
  perform homebase.create_household(h2, 'Weg');
  perform homebase.create_household(h3, 'Zweiter');
  cq := homebase.create_invitation(h, 'member', 7, null) ->> 'code';
  cr := homebase.create_invitation(h, 'guest', 7, null) ->> 'code';
  perform pg_temp.als(q);
  perform homebase.accept_invitation(cq, 'Kim');
  perform pg_temp.als(r);
  perform homebase.accept_invitation(cr, 'Robin');

  -- Video-Link
  perform pg_temp.als(p);
  insert into homebase.recipes (id, household_id, title, servings, video_url) values (g, h, 'Lasagne', 4, 'https://youtu.be/beispiel');
  perform pg_temp.als(q);
  update homebase.recipes set video_url = 'https://youtu.be/anders', updated_at = pg_temp.z('2100-01-02') where id = g;
  perform pg_temp.als(r);
  perform pg_temp.pruefe((select video_url from homebase.recipes where id = g) = 'https://youtu.be/anders', '445 Mitglieder ändern den Video-Link, Gäste sehen ihn');
  update homebase.recipes set video_url = null, updated_at = pg_temp.z('2100-01-03') where id = g;
  perform pg_temp.als(s);
  perform pg_temp.pruefe(not exists (select 1 from homebase.recipes where id = g), '446 Fremde sehen ihn nicht');
  perform pg_temp.als(p);
  perform pg_temp.pruefe((select video_url from homebase.recipes where id = g) = 'https://youtu.be/anders', '447 Gäste ändern ihn nicht');
  foreach f in array array['javascript:alert(1)', 'data:text/html,x', 'youtu.be/x', '', 'https://' || repeat('x', 1000)] loop
    begin
      update homebase.recipes set video_url = f, updated_at = pg_temp.z('2100-01-04') where id = g;
      raise exception 'FEHLER: 448 nur http/https bis 1000 Zeichen: %', left(f, 20);
    exception when check_violation then null;
    end;
  end loop;

  -- Erlauben und zählen: nur der Server
  begin
    perform homebase.begin_recipe_import(h, p);
    raise exception 'FEHLER: 449 angemeldet nicht direkt aufrufbar';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
  begin
    perform homebase.begin_recipe_import(h, p);
    raise exception 'FEHLER: 450 ohne Anmeldung auch nicht';
  exception when insufficient_privilege then null;
  end;

  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
  perform pg_temp.pruefe(homebase.begin_recipe_import(h, p) and homebase.begin_recipe_import(h, q), '451 Eigentümer und Mitglieder dürfen');
  foreach u in array array[r, s, gen_random_uuid(), null] loop
    begin
      perform homebase.begin_recipe_import(h, u);
      raise exception 'FEHLER: 452 Gäste, Fremde und Unbekannte dürfen nicht';
    exception when insufficient_privilege then null;
    end;
  end loop;
  execute 'reset role';
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.invitation_attempts where key in ('import:' || r::text, 'import:' || s::text)), '453 Abgelehntes wird nicht gezählt');

  perform pg_temp.als(p);
  perform homebase.delete_household(h2);
  execute 'reset role';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  begin
    perform homebase.begin_recipe_import(h2, p);
    raise exception 'FEHLER: 454 in einem gelöschten Haushalt nicht';
  exception when insufficient_privilege then null;
  end;

  for i in 2..20 loop
    perform pg_temp.pruefe(homebase.begin_recipe_import(h, p), '455 bis zum 20. in einer Stunde geht es');
  end loop;
  perform pg_temp.pruefe(not homebase.begin_recipe_import(h, p) and (select count(*) from homebase_private.invitation_attempts where key = 'import:' || p::text) = 20,
    '456 der 21. in einer Stunde nicht, und er zählt nicht mit');
  perform pg_temp.pruefe(not homebase.begin_recipe_import(h3, p), '457 die Grenze gilt je Person, nicht je Haushalt');
  perform pg_temp.pruefe(homebase.begin_recipe_import(h, q), '458 andere Personen sind davon nicht betroffen');

  update homebase_private.invitation_attempts set at = now() - interval '2 hours' where key = 'import:' || p::text;
  perform pg_temp.pruefe(homebase.begin_recipe_import(h, p), '459 nach einer Stunde geht es wieder');
  insert into homebase_private.invitation_attempts (key, failed, at) select 'import:' || p::text, false, now() - interval '3 hours' from generate_series(1, 39);
  perform pg_temp.pruefe(not homebase.begin_recipe_import(h, p), '460 höchstens 60 am Tag');
  update homebase_private.invitation_attempts set at = now() - interval '25 hours' where key = 'import:' || p::text;
  -- Zwei Schritte: Im selben Befehl sähe die Zählung noch den Stand vor dem Aufruf
  perform pg_temp.pruefe(homebase.begin_recipe_import(h, p), '461a am nächsten Tag geht es wieder');
  perform pg_temp.pruefe((select count(*) from homebase_private.invitation_attempts where key = 'import:' || p::text) = 1,
    '461b Älteres als ein Tag ist gelöscht');

  -- Einladungen zählen getrennt
  insert into homebase_private.invitation_attempts (key, failed) select 'import:' || s::text, true from generate_series(1, 200);
  perform pg_temp.pruefe(not homebase_private.too_many_attempts('user:' || s::text, true), '462 Importe sperren keine Einladung');

  -- Konto löschen
  v := pg_temp.abdruck(array[h], q);
  perform homebase_private.delete_account(q);
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.invitation_attempts where key = 'import:' || q::text)
    and exists (select 1 from homebase_private.invitation_attempts where key = 'import:' || p::text), '463 beim Konto-Löschen gehen nur die eigenen Zähler mit');
  perform pg_temp.pruefe((select video_url from homebase.recipes where id = g) = 'https://youtu.be/anders' and v = pg_temp.abdruck(array[h], q),
    '464 das Rezept bleibt samt Video, und kein anderer Haushalt ist verändert');
  perform set_config('request.jwt.claims', '', true);
end $$;

-- -----------------------------------------------------------------------------------------------------
-- 0028: Push-Benachrichtigungen. Eigene Testnutzer: T (Eigentümerin), U (Mitglied), V (Gast) und W (fremd)
-- -----------------------------------------------------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('28282828-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  'test-push-' || n || '@homebase.invalid', '{}', '{}', now(), now() from generate_series(1, 4) n;
-- Je Person eine Anmeldung, T hat zwei
insert into auth.sessions (id, user_id, created_at, updated_at, aal)
select ('28282828-1111-4000-8000-00000000000' || n)::uuid, ('28282828-0000-4000-8000-00000000000' || case n when 5 then 1 else n end)::uuid, now(), now(), 'aal1'
  from generate_series(1, 5) n;

create function pg_temp.als_geraet(n integer) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '28282828-0000-4000-8000-00000000000' || case n when 5 then 1 else n end,
    'session_id', '28282828-1111-4000-8000-00000000000' || n, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.als_server() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('role', 'service_role', true);
end $$;

do $$
declare
  t   uuid := '28282828-0000-4000-8000-000000000001';
  u   uuid := '28282828-0000-4000-8000-000000000002';
  v   uuid := '28282828-0000-4000-8000-000000000003';
  w   uuid := '28282828-0000-4000-8000-000000000004';
  s1  uuid := '28282828-1111-4000-8000-000000000001';
  s2  uuid := '28282828-1111-4000-8000-000000000002';
  s3  uuid := '28282828-1111-4000-8000-000000000003';
  s4  uuid := '28282828-1111-4000-8000-000000000004';
  s5  uuid := '28282828-1111-4000-8000-000000000005';
  h   uuid := gen_random_uuid();
  h2  uuid := gen_random_uuid();
  se  uuid := gen_random_uuid();
  ad  text := 'https://fcm.googleapis.com/fcm/send/test-';
  k   text := repeat('A', 87);
  a   text := repeat('B', 22);
  tag date := (now() at time zone 'Europe/Berlin')::date;
  jetzt time := (now() at time zone 'Europe/Berlin')::time;
  passt time := case when (now() at time zone 'Europe/Berlin')::time > '00:10' then least((now() at time zone 'Europe/Berlin')::time - interval '5 minutes', '22:00') else '00:00' end;
  cu text; cv text; f text; r jsonb; x jsonb; karte text; n integer; mf uuid := gen_random_uuid(); fp jsonb;
begin
  perform pg_temp.als_geraet(1);
  perform homebase.create_household(h, 'Push');
  perform homebase.create_household(h2, 'Push zwei');
  cu := homebase.create_invitation(h, 'member', 7, null) ->> 'code';
  cv := homebase.create_invitation(h, 'guest', 7, null) ->> 'code';
  perform pg_temp.als_geraet(2);
  perform homebase.accept_invitation(cu, 'Kim');
  perform pg_temp.als_geraet(3);
  perform homebase.accept_invitation(cv, 'Robin');

  -- Gerät einschalten: nur für die eigene Anmeldung, nur zu bekannten Zustelldiensten
  perform pg_temp.als_geraet(1);
  perform homebase.push_register(ad || '1', k, a, false);
  perform homebase.push_register(ad || '1', k, a, true);
  perform pg_temp.als_geraet(5);
  perform homebase.push_register('https://web.push.apple.com/abc', k, a, false);
  perform pg_temp.als_geraet(2);
  perform homebase.push_register('https://updates.push.services.mozilla.com/wpush/v2/x', k, a, false);
  perform pg_temp.als_geraet(3);
  perform homebase.push_register('https://wns2-par02p.notify.windows.com/w/?token=x', k, a, false);
  foreach f in array array['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.boese.example/x', 'https://fcm.googleapis.com@boese.example/x',
      'https://boese.example/fcm.googleapis.com/', 'https://127.0.0.1/x', 'https://fcm.googleapis.com:8080/x', 'https://fcm.googleapis.com', 'https://xpush.apple.com/x',
      'https://fcm.googleapis.com/a b', E'https://fcm.googleapis.com/a\nb', 'https://fcm.googleapis.com/' || repeat('x', 1000), ''] loop
    begin
      perform homebase.push_register(f, k, a, false);
      raise exception 'FEHLER: 465 % darf kein Ziel sein', left(f, 60);
    exception when check_violation then null;
    end;
  end loop;
  begin
    perform homebase.push_register(ad || 'z', 'kurz', a, false);
    raise exception 'FEHLER: 466 ungültiger Geräteschlüssel';
  exception when check_violation then null;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', w, 'session_id', s1, 'role', 'authenticated')::text, true);
  begin
    perform homebase.push_register(ad || 'w', k, a, false);
    raise exception 'FEHLER: 467 mit der Anmeldung einer anderen Person geht es nicht';
  exception when insufficient_privilege then null;
  end;
  perform homebase.push_unregister();
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) from homebase_private.push_devices where user_id in (t, u, v, w)) = 4
    and (select detailed and endpoint = ad || '1' from homebase_private.push_devices where session_id = s1), '468 je Anmeldung ein Gerät, „Ausführlich“ gemerkt, niemand schaltet fremde Geräte ab');

  -- Niemand aus der App kommt an Geräte, Karten, Schlüssel oder Server-Funktionen
  foreach f in array array['select count(*) from homebase_private.push_devices', 'select count(*) from homebase_private.push_sent', 'select count(*) from homebase_private.push_tickets',
      'select count(*) from vault.secrets', 'select count(*) from vault.decrypted_secrets', 'select homebase.push_keys()', 'select homebase_private.push_keys()',
      'select homebase.push_keys_create(repeat(''x'', 200))', 'select homebase.push_begin(''x'')', 'select homebase_private.push_begin(''x'')', 'select homebase_private.push_tick()',
      'select * from homebase_private.push_due()', 'select homebase.push_test(''' || s1 || ''')', 'select homebase.push_read(''' || s1 || ''', current_date)',
      'select homebase_private.push_session_user(''' || s1 || ''')', 'select homebase.push_finish(''' || t || ''', current_date, ''{}'', true)', 'select count(*) from cron.job',
      'select cron.schedule(''x'', ''* * * * *'', ''select 1'')'] loop
    foreach cu in array array['authenticated', 'anon'] loop
      perform pg_temp.als_geraet(1);
      perform set_config('role', cu, true);
      begin
        execute f;
        raise exception 'FEHLER: 469 % darf nicht: %', cu, f;
      exception when insufficient_privilege then null;
      end;
      execute 'reset role';
    end loop;
  end loop;
  foreach f in array array['homebase_private.push_devices', 'homebase_private.push_sent', 'homebase_private.push_tickets', 'homebase.push_settings'] loop
    perform pg_temp.pruefe((select relrowsecurity from pg_class where oid = f::regclass), '470 RLS ist an: ' || f);
  end loop;
  perform pg_temp.als_server();
  foreach f in array array['select count(*) from homebase_private.push_devices', 'select count(*) from homebase_private.push_tickets', 'select homebase_private.push_tick()'] loop
    begin
      execute f;
      raise exception 'FEHLER: 471 auch der Server kommt nicht direkt heran: %', f;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    perform set_config('role', 'anon', true);
    perform homebase.push_register(ad || 'anon', k, a, false);
    raise exception 'FEHLER: 472 ohne Anmeldung geht nichts';
  exception when insufficient_privilege then null;
  end;

  -- Einstellungen: nur die eigenen
  perform pg_temp.als_geraet(1);
  insert into homebase.push_settings (daily_time, muted_kinds) values (passt, '{}');
  perform pg_temp.als_geraet(2);
  perform pg_temp.pruefe((select count(*) from homebase.push_settings) = 0, '473 fremde Einstellungen sind unsichtbar');
  update homebase.push_settings set daily_on = false;
  begin
    insert into homebase.push_settings (user_id) values (w);
    raise exception 'FEHLER: 474 nicht für andere anlegen';
  exception when insufficient_privilege then null;
  end;
  insert into homebase.push_settings (daily_time) values (passt);
  begin
    update homebase.push_settings set user_id = w;
    raise exception 'FEHLER: 475 nicht auf andere übertragen';
  exception when insufficient_privilege then null;
  end;
  foreach f in array array['update homebase.push_settings set muted_kinds = ''{quatsch}''', 'update homebase.push_settings set daily_time = ''22:01'''] loop
    begin
      execute f;
      raise exception 'FEHLER: 476 %', f;
    exception when check_violation then null;
    end;
  end loop;
  begin
    delete from homebase.push_settings;
    raise exception 'FEHLER: 477 kein Löschen';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform pg_temp.pruefe((select daily_on from homebase.push_settings where user_id = t), '478 T ist unverändert');

  -- Inhalte für heute: gemeinsames, privates von T, privates von U, Finanzen
  perform pg_temp.als_geraet(1);
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, visibility, notes, location) values
    (gen_random_uuid(), h, 'Termin gemeinsam', tag, tag, 'household', 'GEHEIMNOTIZ', 'GEHEIMORT'), (gen_random_uuid(), h, 'Termin T privat', tag, tag, 'private', null, null),
    (gen_random_uuid(), h, 'Termin morgen', tag + 1, tag + 1, 'household', null, null), (gen_random_uuid(), h2, 'Termin Haushalt zwei', tag, tag, 'household', null, null);
  insert into homebase.tasks (id, household_id, title, due_on, visibility) values
    (gen_random_uuid(), h, 'Aufgabe gemeinsam', tag - 1, 'household'), (gen_random_uuid(), h, 'Aufgabe T privat', tag, 'private'), (gen_random_uuid(), h, 'Aufgabe morgen', tag + 1, 'household');
  insert into homebase.finance_entries (id, household_id, kind, title, steps, cancel_by, visibility) values
    (gen_random_uuid(), h, 'expense', 'Vertrag gemeinsam', '[{"from":"2020-01-01","cents":98765,"every":1}]', tag + 7, 'household'),
    (gen_random_uuid(), h, 'expense', 'Vertrag T privat', '[{"from":"2020-01-01","cents":98765,"every":1}]', tag + 30, 'private'),
    (gen_random_uuid(), h, 'expense', 'Vertrag spaeter', '[{"from":"2020-01-01","cents":98765,"every":1}]', tag + 8, 'household');
  insert into homebase.meal_plan_entries (id, household_id, planned_on, slot, title) values (gen_random_uuid(), h, tag, 'dinner', 'Gemuesesuppe');
  -- Serie mit geändertem Tag, Wiederholung mit Häkchen kurz nach Mitternacht, Bereich im Putzplan, Wochendienst, Vorrat
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, recurrence, visibility) values (se, h, 'Serie', tag - 7, tag - 7, 'FREQ=WEEKLY', 'household');
  insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, title, starts_on, ends_on, visibility) values (gen_random_uuid(), h, se, tag, 'Serie anders', tag, tag, 'household');
  insert into homebase.task_categories (id, household_id, name, cleaning_area) values (se, h, 'Bad', true);
  insert into homebase.tasks (id, household_id, title, due_on, recurrence, category_id, visibility) values (se, h, 'Putzen', tag - 7, 'FREQ=WEEKLY', se, 'household');
  insert into homebase.task_completions (id, household_id, task_id, due_on, completed_at, completed_by)
    select gen_random_uuid(), h, se, tag - 7, (tag - 1 + time '00:30') at time zone 'Europe/Berlin', m.id from homebase.household_members m where m.household_id = h and m.user_id = t;
  insert into homebase.cleaning_duty (id, household_id, members, starts_on)
    select h, h, array_agg(m.id), date_trunc('week', tag)::date from homebase.household_members m where m.household_id = h and m.role <> 'guest';
  insert into homebase.items (id, household_id, name, name_key)
    select extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989'::uuid, h::text || ':item:' || lower(ware)), h, ware, lower(ware) from unnest(array['Joghurt', 'Butter']) ware;
  insert into homebase.pantry_stock (id, household_id, item_id, expires_on)
    select gen_random_uuid(), h, i.id, case i.name when 'Joghurt' then tag + 3 else tag + 2 end from homebase.items i where i.household_id = h;
  perform pg_temp.als_geraet(2);
  insert into homebase.tasks (id, household_id, title, due_on, visibility) values (gen_random_uuid(), h, 'Aufgabe U privat', tag, 'private');

  perform pg_temp.als_server();
  r := homebase.push_read(s1, tag);
  perform pg_temp.pruefe(current_setting('role') = 'service_role' and current_setting('request.jwt.claims') = '{"role":"service_role"}', '479 danach ist der Server wieder der Server');
  perform pg_temp.pruefe(r::text like '%Termin gemeinsam%' and r::text like '%Termin T privat%' and r::text like '%Termin Haushalt zwei%' and r::text like '%Aufgabe gemeinsam%'
    and r::text like '%Aufgabe T privat%' and r::text like '%Vertrag gemeinsam%' and r::text like '%Vertrag T privat%' and r::text like '%Gemuesesuppe%', '480 T bekommt Gemeinsames und eigenes Privates');
  select e into x from jsonb_array_elements(r) e where e ->> 'household_id' = h::text;
  perform pg_temp.pruefe(x @> jsonb_build_object(
      'changes', jsonb_build_array(jsonb_build_object('event_id', se, 'original_on', tag, 'title', 'Serie anders')),
      'tasks', jsonb_build_array(jsonb_build_object('id', se, 'recurrence', 'FREQ=WEEKLY', 'category_id', se)),
      'completions', jsonb_build_array(jsonb_build_object('task_id', se, 'due_on', tag - 7, 'completed_at', (tag - 1)::text || 'T00:30:00')),
      'categories', jsonb_build_array(jsonb_build_object('id', se, 'cleaning_area', true)), 'duty', jsonb_build_object('active', true),
      'stock', jsonb_build_array(jsonb_build_object('name', 'Joghurt', 'expires_on', tag + 3)))
    and jsonb_array_length(x -> 'stock') = 1 and jsonb_array_length(x -> 'duty' -> 'members') = 2, '480a Serien, Häkchen (deutsche Uhrzeit), Putzplan, Wochendienst und Vorrat kommen vollständig an');
  perform pg_temp.pruefe(r::text not like '%U privat%' and r::text not like '%morgen%' and r::text not like '%spaeter%', '481 aber nichts Privates von U und nichts, was nicht dran ist');
  perform pg_temp.pruefe(r::text not like '%GEHEIM%' and r::text not like '%98765%', '482 Notizen, Orte und Beträge verlassen die Datenbank nicht');
  r := homebase.push_read(s2, tag);
  perform pg_temp.pruefe(r::text like '%Aufgabe U privat%' and r::text like '%Vertrag gemeinsam%' and r::text not like '%T privat%' and r::text not like '%Haushalt zwei%', '483 U sieht nichts Privates von T und keinen fremden Haushalt');
  r := homebase.push_read(s3, tag);
  perform pg_temp.pruefe(r::text like '%Termin gemeinsam%' and r::text not like '%Vertrag%' and r::text not like '%privat %' and r::text not like '%T privat%', '484 Gäste bekommen nichts aus den Finanzen');
  perform pg_temp.pruefe(homebase.push_read(s4, tag)::text not like '%gemeinsam%', '485 Fremde bekommen nichts aus diesem Haushalt');
  perform pg_temp.pruefe(homebase.push_read(gen_random_uuid(), tag) is null, '486 unbekannte Anmeldung: nichts');
  perform pg_temp.als_geraet(1);
  update homebase.push_settings set muted_households = array[h2];
  perform pg_temp.als_server();
  r := homebase.push_read(s1, tag);
  perform pg_temp.pruefe(r::text not like '%Haushalt zwei%' and r::text like '%Termin gemeinsam%', '487 abgeschalteter Haushalt fehlt');

  -- Wer ist dran?
  execute 'reset role';
  delete from homebase_private.push_devices where session_id = s3;
  perform pg_temp.pruefe((select count(*) from homebase_private.push_due() d where d.user_id in (t, u)) = 2, '488 T und U sind dran, T mit zwei Geräten nur einmal');
  update homebase.push_settings set daily_on = false where user_id = u;
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_due() d where d.user_id = u), '489 ausgeschalteter Überblick');
  update homebase.push_settings set daily_on = true, daily_time = '22:00' where user_id = u;
  perform pg_temp.pruefe(jetzt >= '22:00' or not exists (select 1 from homebase_private.push_due() d where d.user_id = u), '490 vor der eingestellten Uhrzeit nicht');
  if jetzt > '02:10' then
    update homebase.push_settings set daily_time = jetzt - interval '121 minutes' where user_id = u;
    perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_due() d where d.user_id = u), '491 mehr als 2 Stunden danach nicht mehr');
  end if;
  update homebase.push_settings set daily_time = passt where user_id = u;
  update auth.sessions set not_after = now() - interval '1 minute' where id = s2;
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_due() d where d.user_id = u) and homebase_private.push_session_user(s2) is null, '492 abgelaufene Anmeldung bekommt nichts');
  update auth.sessions set not_after = null where id = s2;
  update auth.users set banned_until = now() + interval '1 day' where id = u;
  perform pg_temp.pruefe(homebase_private.push_session_user(s2) is null, '493 gesperrtes Konto bekommt nichts');
  update auth.users set banned_until = null where id = u;
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret) values (mf, u, 'Push-Test', 'totp', 'verified', now(), now(), 'nur-ein-test');
  perform pg_temp.pruefe(homebase_private.push_session_user(s2) is null, '494 Zwei-Faktor an: Anmeldung ohne Code bekommt nichts');
  perform pg_temp.als_geraet(2);
  begin
    perform homebase.push_register(ad || '2', k, a, false);
    raise exception 'FEHLER: 495 ohne Code nicht einschalten';
  exception when sqlstate 'PT401' then null;
  end;
  begin
    select count(*) into n from homebase.push_settings;
    raise exception 'FEHLER: 496 ohne Code keine Einstellungen';
  exception when sqlstate 'PT401' then null;
  end;
  execute 'reset role';
  update auth.sessions set aal = 'aal2' where id = s2;
  perform pg_temp.als_server();
  perform pg_temp.pruefe(homebase.push_read(s2, tag)::text like '%Aufgabe U privat%', '497 mit Code geht es wieder');
  execute 'reset role';
  delete from auth.mfa_factors where id = mf;

  -- Zeitgeber: eine Karte je Aufruf, gespeichert nur als Prüfsumme, einmal gültig
  delete from homebase_private.push_tickets;
  perform homebase_private.push_tick();
  select convert_from(q.body, 'UTF8')::jsonb ->> 'ticket' into karte from net.http_request_queue q
   where q.url = 'https://wjaefsxhantlwhcxauwh.supabase.co/functions/v1/homebase-push' order by q.id desc limit 1;
  perform pg_temp.pruefe(karte ~ '^[0-9a-f]{64}$' and (select count(*) = 1 and bool_and(hash = sha256(convert_to(karte, 'UTF8')) and expires_at <= now() + interval '2 minutes') from homebase_private.push_tickets),
    '498 die Karte steht nur als Prüfsumme da');
  perform pg_temp.pruefe((select string_agg(q.headers::text, '') from net.http_request_queue q) !~* 'authorization|apikey|service_role', '499 im Aufruf steckt kein Schlüssel');
  perform pg_temp.pruefe((select command from cron.job where jobname = 'homebase-push') = 'select homebase_private.push_tick()', '500 im Zeitplan steht nur der Aufruf');
  perform pg_temp.als_server();
  foreach f in array array['', repeat('0', 64), upper(karte), karte || ' '] loop
    begin
      perform homebase.push_begin(f);
      raise exception 'FEHLER: 501 falsche Karte';
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    perform homebase.push_begin(null);
    raise exception 'FEHLER: 502 ohne Karte';
  exception when insufficient_privilege then null;
  end;
  r := homebase.push_begin(karte);
  select e into x from jsonb_array_elements(r) e where e ->> 'user' = t::text;
  perform pg_temp.pruefe(x ->> 'day' = tag::text and jsonb_array_length(x -> 'devices') = 2 and x -> 'muted' = '[]'::jsonb, '503 T mit beiden Geräten und Einstellungen');
  begin
    perform homebase.push_begin(karte);
    raise exception 'FEHLER: 504 eine Karte gilt nur einmal';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_due() d where d.user_id in (t, u)), '505 heute nicht noch einmal');
  insert into homebase_private.push_tickets values (sha256(convert_to('alt', 'UTF8')), now() - interval '1 second');
  perform pg_temp.als_server();
  begin
    perform homebase.push_begin('alt');
    raise exception 'FEHLER: 506 abgelaufene Karte';
  exception when insufficient_privilege then null;
  end;

  -- Danach: abgemeldete Geräte weg, bei Störung neuer Versuch, beides nur für die genannte Person
  perform homebase.push_finish(u, tag, array[ad || '1'], false);
  perform homebase.push_finish(t, tag, array['https://web.push.apple.com/abc'], true);
  execute 'reset role';
  perform pg_temp.pruefe((select array_agg(session_id) from homebase_private.push_devices where user_id = t) = array[s1], '507 nur das abgemeldete Gerät von T ist weg');
  perform pg_temp.pruefe((select array_agg(d.user_id) from homebase_private.push_due() d where d.user_id in (t, u)) = array[t], '508 nur T bekommt einen neuen Versuch');

  -- Testmeldung: nur an das eigene Gerät, nicht zu schnell
  perform pg_temp.als_server();
  perform pg_temp.pruefe(homebase.push_test(s1) ->> 'endpoint' = ad || '1', '509 Testmeldung an dieses Gerät');
  perform pg_temp.pruefe(homebase.push_test(s1) is null and homebase.push_test(s4) is null, '510 nicht gleich noch einmal, und nicht ohne eingeschaltetes Gerät');

  -- Schlüssel: einmal, nie überschrieben. Gibt es schon einen echten, bleibt er unangetastet
  f := homebase.push_keys();
  cu := homebase.push_keys_create('{"test":"' || repeat('x', 150) || '"}');
  cv := homebase.push_keys_create('{"test":"' || repeat('y', 150) || '"}');
  perform pg_temp.pruefe(cu = coalesce(f, '{"test":"' || repeat('x', 150) || '"}') and cv = cu and homebase.push_keys() = cu, '511 der erste Schlüssel bleibt');
  execute 'reset role';
  perform pg_temp.pruefe((select count(*) = 1 and bool_and(secret <> cu) from vault.secrets where name = 'homebase_push_vapid'), '512 im Tresor liegt er verschlüsselt');

  -- Dasselbe Gerät, anderes Konto
  perform pg_temp.als_geraet(4);
  perform homebase.push_register(ad || '1', k, a, false);
  execute 'reset role';
  perform pg_temp.pruefe((select array_agg(session_id) from homebase_private.push_devices where endpoint = ad || '1') = array[s4], '513 ein Gerät gehört immer nur der letzten Anmeldung');
  perform pg_temp.als_geraet(1);
  perform homebase.push_register(ad || '1', k, a, false);

  -- Austritt, Abmelden, Konto löschen
  perform pg_temp.als_geraet(2);
  perform homebase.leave_household(h);
  perform pg_temp.als_server();
  perform pg_temp.pruefe(homebase.push_read(s2, tag)::text not like '%gemeinsam%', '514 nach dem Austritt nichts mehr aus dem Haushalt');
  execute 'reset role';
  delete from auth.sessions where id = s2;
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_devices where session_id = s2), '515 Abmelden entfernt das Gerät');
  perform pg_temp.als_geraet(1);
  perform homebase.push_unregister();
  execute 'reset role';
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_devices where user_id = t), '516 Ausschalten entfernt das Gerät');
  perform pg_temp.als_geraet(3);
  perform homebase.push_register(ad || '3', k, a, false);
  insert into homebase.push_settings (daily_on) values (true);
  execute 'reset role';
  insert into homebase_private.push_sent values (v, tag);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  fp := pg_temp.abdruck(array[h], v);
  perform homebase_private.delete_account(v);
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_devices where user_id = v) and not exists (select 1 from homebase.push_settings where user_id = v)
    and not exists (select 1 from homebase_private.push_sent where user_id = v), '517 Konto löschen nimmt alles mit');
  perform pg_temp.pruefe(fp = pg_temp.abdruck(array[h], v) and exists (select 1 from homebase.push_settings where user_id = t), '518 und sonst nichts');
  perform set_config('request.jwt.claims', '', true);
end $$;

-- -----------------------------------------------------------------------------------------------------
-- 0029: Erinnerungen, Neues aus dem Haushalt, Ruhezeit. Eigene Testnutzer: 1 (Eigentümerin), 2 (Mitglied), 3 (Gast), 4 (fremd), 5 (tritt bei)
-- -----------------------------------------------------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('29292929-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  'test-neu-' || n || '@homebase.invalid', '{}', '{}', now(), now() from generate_series(1, 5) n;
insert into auth.sessions (id, user_id, created_at, updated_at, aal)
select ('29292929-1111-4000-8000-00000000000' || n)::uuid, ('29292929-0000-4000-8000-00000000000' || n)::uuid, now(), now(), 'aal1' from generate_series(1, 5) n;

create function pg_temp.als_neu(n integer) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '29292929-0000-4000-8000-00000000000' || n,
    'session_id', '29292929-1111-4000-8000-00000000000' || n, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
-- Wer hat was auf dem Merkzettel? Liest und leert ihn. Danach ist wieder die Datenbank selbst am Zug
create function pg_temp.neues() returns text language plpgsql as $$
declare r text;
begin
  execute 'reset role';
  select coalesce(string_agg(right(n.user_id::text, 1) || ':' || n.kind || case when n.moved then ':verlegt' else '' end || case when n.day is not null then ':tag' else '' end, ' '
    order by n.user_id, n.kind, n.day nulls first), '') into r from homebase_private.push_news n where n.user_id::text like '29292929%';
  delete from homebase_private.push_news where user_id::text like '29292929%';
  return r;
end $$;
-- Eine gültige Karte, wie sie push_tick ausstellt
create function pg_temp.karte() returns text language plpgsql as $$
declare k text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into homebase_private.push_tickets values (sha256(convert_to(k, 'UTF8')), now() + interval '2 minutes');
  return k;
end $$;

do $$
declare
  n1  uuid := '29292929-0000-4000-8000-000000000001';
  n2  uuid := '29292929-0000-4000-8000-000000000002';
  n3  uuid := '29292929-0000-4000-8000-000000000003';
  n4  uuid := '29292929-0000-4000-8000-000000000004';
  n5  uuid := '29292929-0000-4000-8000-000000000005';
  g1  uuid := '29292929-1111-4000-8000-000000000001';
  g2  uuid := '29292929-1111-4000-8000-000000000002';
  g3  uuid := '29292929-1111-4000-8000-000000000003';
  g4  uuid := '29292929-1111-4000-8000-000000000004';
  h   uuid := gen_random_uuid();
  a1  uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); a4 uuid := gen_random_uuid();
  e1  uuid := gen_random_uuid(); e2 uuid := gen_random_uuid(); e3 uuid := gen_random_uuid(); e4 uuid := gen_random_uuid(); e5 uuid := gen_random_uuid();
  c1  uuid := gen_random_uuid();
  ad  text := 'https://fcm.googleapis.com/fcm/send/neu-';
  k   text := repeat('A', 87);
  a   text := repeat('B', 22);
  jetzt timestamp := date_trunc('minute', now() at time zone 'Europe/Berlin');
  tag date := (now() at time zone 'Europe/Berlin')::date;
  cu text; cv text; cw text; f text; r jsonb; x jsonb; m1 uuid; m2 uuid; m3 uuid; i integer; fp jsonb; bald timestamp;
begin
  perform pg_temp.als_neu(1);
  perform homebase.create_household(h, 'Neues');
  cu := homebase.create_invitation(h, 'member', 7, null) ->> 'code';
  cv := homebase.create_invitation(h, 'guest', 7, null) ->> 'code';
  cw := homebase.create_invitation(h, 'member', 7, null) ->> 'code';
  perform homebase.push_register(ad || '1', k, a, true);
  perform pg_temp.als_neu(2);
  perform homebase.push_register(ad || '2', k, a, true);
  perform homebase.accept_invitation(cu, 'Kim');
  perform pg_temp.pruefe(pg_temp.neues() = '1:member', '519 Beitritt: nur die anderen erfahren es');
  perform pg_temp.als_neu(3);
  perform homebase.accept_invitation(cv, 'Robin');
  perform pg_temp.pruefe(pg_temp.neues() = '1:member 2:member', '520 auch der nächste Beitritt');
  select id into m1 from homebase.household_members where household_id = h and user_id = n1;
  select id into m2 from homebase.household_members where household_id = h and user_id = n2;
  select id into m3 from homebase.household_members where household_id = h and user_id = n3;

  -- Gesperrt für App und Besucher, Merkzettel auch für den Server
  foreach f in array array['select count(*) from homebase_private.push_news', 'select count(*) from homebase_private.push_reminded', 'select homebase.push_start(''x'')',
      'select homebase_private.push_start(''x'')', 'select homebase.push_claim(''' || n1 || ''', now(), ''[]'')', 'select homebase_private.push_claim(''' || n1 || ''', now(), ''[]'')',
      'select homebase.push_release(''' || n1 || ''', now(), true, true)', 'select homebase_private.push_release(''' || n1 || ''', now(), true, true)',
      'select homebase.push_read_now(''' || g1 || ''', localtimestamp, ''[]'')', 'select * from homebase_private.push_news_due()', 'select * from homebase_private.push_reminder_due()',
      'select homebase_private.push_note(''' || n1 || ''', ''' || h || ''', ''task'', ''' || h || ''', null, false, null, null, null)'] loop
    foreach cv in array array['authenticated', 'anon'] loop
      begin
        perform set_config('role', cv, true);
        execute f;
        raise exception 'FEHLER: 521 % darf %', cv, f;
      exception when insufficient_privilege then null;
      end;
    end loop;
  end loop;
  foreach f in array array['select count(*) from homebase_private.push_news', 'select count(*) from homebase_private.push_reminded', 'select * from homebase_private.push_news_due()'] loop
    begin
      perform pg_temp.als_server();
      execute f;
      raise exception 'FEHLER: 522 der Server darf %', f;
    exception when insufficient_privilege then null;
    end;
  end loop;
  execute 'reset role';
  perform pg_temp.pruefe((select bool_and(relrowsecurity) from pg_class where oid in ('homebase_private.push_news'::regclass, 'homebase_private.push_reminded'::regclass)), '523 RLS an');

  -- Aufgaben: zugeteilt ja, für sich selbst, privat, ohne Gerät und „reihum“ nein
  perform pg_temp.als_neu(1);
  insert into homebase.tasks (id, household_id, title, assigned_to) values (a1, h, 'Fahrrad', m2);
  perform pg_temp.pruefe(pg_temp.neues() = '2:task', '524 zugeteilt');
  perform pg_temp.als_neu(1);
  insert into homebase.tasks (id, household_id, title, assigned_to) values (a2, h, 'Eigene', m1), (a3, h, 'Fuer Robin', m3), (a4, h, 'Niemand', null);
  insert into homebase.tasks (id, household_id, title, visibility) values (gen_random_uuid(), h, 'Privat', 'private');
  perform pg_temp.pruefe(pg_temp.neues() = '', '525 eigene, nicht zugeteilte, private und ohne Gerät: nichts');
  perform pg_temp.als_neu(1);
  update homebase.tasks set title = 'Fahrrad aufpumpen', updated_at = now() + interval '1 second' where id = a1;
  perform pg_temp.pruefe(pg_temp.neues() = '', '526 anderer Titel ist nichts Neues');
  perform pg_temp.als_neu(1);
  update homebase.tasks set assigned_to = m2, updated_at = now() + interval '1 second' where id = a4;
  perform pg_temp.pruefe(pg_temp.neues() = '2:task', '527 nachträglich zugeteilt');
  perform pg_temp.als_neu(1);
  update homebase.tasks set due_on = tag, recurrence = 'FREQ=DAILY', rotation = array[m1, m2], assigned_to = m1, updated_at = now() + interval '2 seconds' where id = a4;
  update homebase.tasks set due_on = tag + 1, assigned_to = m2, updated_at = now() + interval '3 seconds' where id = a4;
  perform pg_temp.pruefe(pg_temp.neues() = '', '528 „reihum“ rückt still weiter');
  -- Upsert wie aus der App, erst neu, dann vorhanden
  perform pg_temp.als_neu(1);
  insert into homebase.tasks (id, household_id, title, assigned_to, updated_at) values (a2, h, 'Eigene', m2, now() + interval '4 seconds')
    on conflict (id) do update set title = excluded.title, assigned_to = excluded.assigned_to, updated_at = excluded.updated_at;
  perform pg_temp.pruefe(pg_temp.neues() = '2:task', '529 Hochladen einer vorhandenen Aufgabe');

  -- Termine: nur mit mir, neu oder verlegt
  perform pg_temp.als_neu(1);
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, start_time, participants, location) values
    (e1, h, 'Zahnarzt', tag + 3, tag + 3, '09:00', array[m1, m2], 'Praxis'), (e2, h, 'Ohne Personen', tag + 3, tag + 3, null, '{}', null), (e3, h, 'Vorbei', tag - 9, tag - 9, null, array[m2], null);
  perform pg_temp.pruefe(pg_temp.neues() = '2:event', '530 neuer Termin: nur die anderen Beteiligten, nichts Vergangenes');
  perform pg_temp.als_neu(1);
  update homebase.calendar_events set title = 'Zahnarzt Kim', location = 'Hof', end_time = '10:00', updated_at = now() + interval '1 second' where id = e1;
  perform pg_temp.pruefe(pg_temp.neues() = '', '531 anderer Titel, Ort, Ende: nichts');
  perform pg_temp.als_neu(1);
  update homebase.calendar_events set start_time = '09:30', updated_at = now() + interval '2 seconds' where id = e1;
  perform pg_temp.pruefe(pg_temp.neues() = '2:event:verlegt', '532 andere Uhrzeit');
  perform pg_temp.als_neu(1);
  update homebase.calendar_events set participants = array[m2], updated_at = now() + interval '1 second' where id = e2;
  perform pg_temp.pruefe(pg_temp.neues() = '2:event', '533 nachträglich dazugenommen');
  perform pg_temp.als_neu(2);
  update homebase.calendar_events set starts_on = tag + 4, ends_on = tag + 4, updated_at = now() + interval '3 seconds' where id = e1;
  perform pg_temp.pruefe(pg_temp.neues() = '1:event:verlegt', '534 verlegt Kim ihn, erfährt es nur die andere Person');
  perform pg_temp.als_neu(1);
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, start_time, recurrence, participants) values (e4, h, 'Training', tag, tag, '18:00', 'FREQ=DAILY', array[m2]);
  perform pg_temp.neues();
  perform pg_temp.als_neu(1);
  insert into homebase.calendar_event_changes (id, household_id, event_id, original_on, title, starts_on, ends_on, start_time, participants) values (c1, h, e4, tag + 1, 'Training lang', tag + 1, tag + 1, '18:00', array[m2]);
  perform pg_temp.pruefe(pg_temp.neues() = '', '535 einzelner Tag mit anderem Titel: nichts');
  perform pg_temp.als_neu(1);
  update homebase.calendar_event_changes set starts_on = tag + 2, ends_on = tag + 2, updated_at = now() + interval '1 second' where id = c1;
  perform pg_temp.pruefe(pg_temp.neues() = '2:event:verlegt:tag', '536 einzelner Tag verlegt');
  perform pg_temp.als_neu(1);
  update homebase.calendar_event_changes set cancelled = true, updated_at = now() + interval '2 seconds' where id = c1;
  update homebase.calendar_events set deleted_at = now(), updated_at = now() + interval '5 seconds' where id = e1;
  perform pg_temp.pruefe(pg_temp.neues() = '', '537 abgesagt oder gelöscht: nichts');

  -- Ausgeschaltet, Haushalt abgeschaltet, und: ein Fehler beim Merken hält das Speichern nie auf
  perform pg_temp.als_neu(2);
  insert into homebase.push_settings (news_on) values (false);
  perform pg_temp.pruefe((select quiet_on and quiet_from = '22:00' and quiet_to = '07:00' from homebase.push_settings), '538 Ruhezeit ist vorbelegt');
  perform pg_temp.als_neu(1);
  insert into homebase.tasks (id, household_id, title, assigned_to) values (gen_random_uuid(), h, 'Aus', m2);
  perform pg_temp.pruefe(pg_temp.neues() = '', '539 ausgeschaltet');
  perform pg_temp.als_neu(2);
  update homebase.push_settings set news_on = true, muted_households = array[h];
  perform pg_temp.als_neu(1);
  insert into homebase.tasks (id, household_id, title, assigned_to) values (gen_random_uuid(), h, 'Stumm', m2);
  perform pg_temp.pruefe(pg_temp.neues() = '', '540 Haushalt abgeschaltet');
  update homebase.push_settings set muted_households = '{}' where user_id = n2;
  alter table homebase_private.push_news add constraint test_kaputt check (kind = 'nie') not valid;
  perform pg_temp.als_neu(1);
  insert into homebase.tasks (id, household_id, title, assigned_to) values (a3, h, 'Trotzdem', m2) on conflict (id) do update set title = excluded.title, assigned_to = excluded.assigned_to, updated_at = now() + interval '1 second';
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, participants) values (e5, h, 'Trotzdem', tag + 1, tag + 1, array[m2]);
  update homebase.calendar_event_changes set cancelled = false, starts_on = tag + 3, ends_on = tag + 3, updated_at = now() + interval '3 seconds' where id = c1;
  perform pg_temp.als_neu(5);
  perform homebase.accept_invitation(cw, 'Alex');
  execute 'reset role';
  perform pg_temp.pruefe((select title = 'Trotzdem' from homebase.tasks where id = a3) and exists (select 1 from homebase.calendar_events where id = e5)
    and (select starts_on = tag + 3 from homebase.calendar_event_changes where id = c1)
    and exists (select 1 from homebase.household_members where household_id = h and user_id = n5) and not exists (select 1 from homebase_private.push_news where user_id in (n1, n2)),
    '541 gespeichert wird auch, wenn das Merken scheitert');
  alter table homebase_private.push_news drop constraint test_kaputt;

  -- Wann wird Neues verschickt? Nach 3 Minuten, nicht in der Ruhezeit (auch über Mitternacht)
  perform pg_temp.als_neu(1);
  update homebase.tasks set assigned_to = null, updated_at = now() + interval '5 seconds' where id in (a1, a2);
  update homebase.tasks set assigned_to = m2, updated_at = now() + interval '6 seconds' where id in (a1, a2);
  execute 'reset role';
  update homebase.push_settings set quiet_on = false where user_id = n2;
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_news_due() d where d.user_id = n2), '542 noch keine 3 Minuten alt');
  update homebase_private.push_news set created_at = now() - interval '4 minutes' where user_id = n2;
  perform pg_temp.pruefe(exists (select 1 from homebase_private.push_news_due() d where d.user_id = n2), '543 jetzt');
  update homebase.push_settings set quiet_on = true, quiet_from = jetzt::time - interval '5 minutes', quiet_to = jetzt::time + interval '5 minutes' where user_id = n2;
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_news_due() d where d.user_id = n2), '544 in der Ruhezeit nicht');
  update homebase.push_settings set quiet_from = jetzt::time + interval '5 minutes', quiet_to = jetzt::time - interval '5 minutes' where user_id = n2;
  perform pg_temp.pruefe(exists (select 1 from homebase_private.push_news_due() d where d.user_id = n2), '545 außerhalb schon');
  update homebase.push_settings set quiet_from = jetzt::time + interval '10 minutes', quiet_to = jetzt::time + interval '5 minutes' where user_id = n2;
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_news_due() d where d.user_id = n2), '546 Ruhezeit über Mitternacht');
  update homebase.push_settings set quiet_from = '12:00', quiet_to = '12:00' where user_id = n2;
  perform pg_temp.pruefe(exists (select 1 from homebase_private.push_news_due() d where d.user_id = n2), '547 gleiche Uhrzeiten = keine Ruhezeit');

  -- Erinnerung: erlaubte Werte, wann sie fällig ist und für wen
  perform pg_temp.pruefe((select bool_and(reminder_minutes is null) from homebase.calendar_events where household_id = h), '548 ohne Auswahl keine Erinnerung');
  begin
    update homebase.calendar_events set reminder_minutes = 5 where id = e5;
    raise exception 'FEHLER: 549 andere Minuten';
  exception when check_violation then null;
  end;
  perform pg_temp.pruefe(homebase_private.push_remind_at('2027-03-28', '18:30', 10::smallint) = '2027-03-28 18:20' and homebase_private.push_remind_at('2027-03-28', '00:05', 1440::smallint) = '2027-03-27 00:05'
    and homebase_private.push_remind_at('2027-03-28', null, 1440::smallint) = '2027-03-27 18:00' and homebase_private.push_remind_at('2027-03-28', null, 0::smallint) = '2027-03-28 08:00'
    and homebase_private.push_remind_at('2027-03-28', null, 60::smallint) = '2027-03-28 08:00', '550 Zeitpunkt der Erinnerung');
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_reminder_due() d where d.user_id in (n1, n2)), '551 niemand ist dran');
  bald := jetzt + interval '8 minutes';
  perform pg_temp.als_neu(1);
  update homebase.calendar_events set starts_on = bald::date, ends_on = bald::date, start_time = bald::time, reminder_minutes = 10, participants = '{}', updated_at = now() + interval '6 seconds' where id = e5;
  execute 'reset role';
  perform pg_temp.pruefe((select array_agg(d.user_id order by d.user_id) from homebase_private.push_reminder_due() d where d.user_id in (n1, n2, n3, n4, n5)) = array[n1, n2], '552 alle im Haushalt mit Gerät');
  update homebase.push_settings set muted_kinds = '{calendar}' where user_id = n2;
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_reminder_due() d where d.user_id = n2), '553 Termine ausgeschaltet');
  update homebase.push_settings set muted_kinds = '{}', quiet_from = '00:00', quiet_to = '23:59' where user_id = n2;
  perform pg_temp.pruefe(exists (select 1 from homebase_private.push_reminder_due() d where d.user_id = n2), '554 Erinnerungen kommen auch in der Ruhezeit');
  update homebase.push_settings set quiet_on = false where user_id = n2;
  bald := jetzt + interval '20 minutes';
  update homebase.calendar_events set starts_on = bald::date, ends_on = bald::date, start_time = bald::time where id = e5;
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_reminder_due() d where d.user_id = n2), '555 zu früh');
  bald := jetzt - interval '25 minutes';
  update homebase.calendar_events set starts_on = bald::date, ends_on = bald::date, start_time = bald::time where id = e5;
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_reminder_due() d where d.user_id = n2), '556 mehr als 30 Minuten zu spät');
  -- Serie: an jedem Tag zur selben Uhrzeit, bis sie endet. Ein verlegter Tag zählt mit seiner eigenen Zeit
  bald := jetzt + interval '5 minutes';
  update homebase.calendar_events set starts_on = bald::date - 20, ends_on = bald::date - 20, start_time = bald::time, recurrence = 'FREQ=DAILY' where id = e5;
  perform pg_temp.pruefe(exists (select 1 from homebase_private.push_reminder_due() d where d.user_id = n2), '557 Serie');
  update homebase.calendar_events set recurrence = 'FREQ=DAILY;UNTIL=' || to_char(tag - 3, 'YYYYMMDD') where id = e5;
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_reminder_due() d where d.user_id = n2), '558 beendete Serie');
  update homebase.calendar_events set reminder_minutes = 10, start_time = jetzt::time + interval '3 hours' where id = e4;
  update homebase.calendar_event_changes set starts_on = bald::date, ends_on = bald::date, start_time = bald::time where id = c1;
  perform pg_temp.pruefe(exists (select 1 from homebase_private.push_reminder_due() d where d.user_id = n2), '559 verlegter Tag');
  -- Private Erinnerung nur für die eigene Person
  update homebase.calendar_events set reminder_minutes = null where id = e4;
  perform pg_temp.als_neu(1);
  insert into homebase.calendar_events (id, household_id, title, starts_on, ends_on, start_time, reminder_minutes, visibility) values (c1, h, 'Geheim', bald::date, bald::date, bald::time, 10, 'private');
  execute 'reset role';
  perform pg_temp.pruefe((select array_agg(d.user_id) from homebase_private.push_reminder_due() d where d.user_id in (n1, n2, n3, n5)) = array[n1], '560 private Erinnerung nur für mich');

  -- Zeitgeber: stößt auch dafür an, räumt auf
  delete from homebase_private.push_news where user_id = n2 and kind = 'event';      -- vom Verlegen eben
  insert into homebase_private.push_news (user_id, household_id, kind, ref, moved) values (n4, h, 'task', a1, false);
  insert into homebase_private.push_news (user_id, household_id, kind, ref, moved, created_at) values (n1, h, 'task', a4, false, now() - interval '25 hours');
  delete from homebase_private.push_tickets;
  insert into homebase_private.push_sent select distinct d.user_id, tag from homebase_private.push_devices d on conflict do nothing;      -- den Überblick hatten alle schon
  perform homebase_private.push_tick();
  perform pg_temp.pruefe((select count(*) from homebase_private.push_tickets) = 1, '561 Karte auch ohne Überblick');
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_news where user_id = n4 or created_at < now() - interval '1 day'), '562 ohne Gerät und Altes ist weg');

  -- Karte einlösen: wer, was, welche Geräte
  cu := pg_temp.karte();
  perform pg_temp.als_server();
  begin
    perform homebase.push_start(repeat('0', 64));
    raise exception 'FEHLER: 563 falsche Karte';
  exception when insufficient_privilege then null;
  end;
  r := homebase.push_start(cu);
  begin
    perform homebase.push_start(cu);
    raise exception 'FEHLER: 564 nur einmal';
  exception when insufficient_privilege then null;
  end;
  select e into x from jsonb_array_elements(r -> 'people') e where e ->> 'user' = n2::text;
  perform pg_temp.pruefe(jsonb_array_length(x -> 'news') = 2 and not (x ->> 'remind')::boolean and x -> 'devices' -> 0 ->> 'endpoint' = ad || '2' and r ->> 'now' like to_char(jetzt, 'YYYY-MM-DD"T"HH24') || '%', '565 Kim: zwei Neuigkeiten');
  select e into f from jsonb_array_elements(r -> 'people') e where e ->> 'user' = n1::text;
  perform pg_temp.pruefe((f::jsonb ->> 'remind')::boolean and f::jsonb -> 'news' = '[]'::jsonb, '566 die andere Person: eine Erinnerung');
  execute 'reset role';
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_news_due() d where d.user_id = n2), '567 nicht noch einmal');
  perform pg_temp.als_server();
  perform homebase.push_release(n2, (r ->> 'taken')::timestamptz, false, true);
  perform homebase.push_release(n1, (r ->> 'taken')::timestamptz, true, true);
  execute 'reset role';
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_news_due() d where d.user_id = n2), '568 nur das Genannte wird freigegeben');
  perform pg_temp.als_server();
  perform homebase.push_release(n2, (r ->> 'taken')::timestamptz, true, false);
  execute 'reset role';
  perform pg_temp.pruefe(exists (select 1 from homebase_private.push_news_due() d where d.user_id = n2), '569 neuer Versuch nach einer Störung');

  -- Lesen als diese Person: nur, was noch stimmt und was sie sehen darf
  perform pg_temp.als_server();
  r := homebase.push_read_now(g2, jetzt, x -> 'news') -> 0;
  perform pg_temp.pruefe(r ->> 'name' = 'Neues' and jsonb_array_length(r -> 'news') = 2 and r::text like '%Fahrrad aufpumpen%' and r::text not like '%Geheim%', '570 Titel, aber nichts Privates von anderen');
  perform pg_temp.pruefe(current_user = 'service_role' and (select auth.uid()) is null, '571 danach wieder der Server');
  r := homebase.push_read_now(g1, jetzt, x -> 'news') -> 0;
  perform pg_temp.pruefe(r -> 'news' = '[]'::jsonb and r::text like '%Geheim%' and r::text like '%"reminder_minutes": 10%', '572 was Kim zugeteilt ist, gehört nicht zu mir; mein Privates schon');
  perform pg_temp.pruefe(homebase.push_read_now(g4, jetzt, x -> 'news') = '[]'::jsonb or homebase.push_read_now(g4, jetzt, x -> 'news')::text not like '%Fahrrad%', '573 Fremde bekommen nichts');
  perform pg_temp.pruefe(homebase.push_read_now(gen_random_uuid(), jetzt, '[]') is null, '574 unbekannte Anmeldung');
  perform pg_temp.als_neu(1);
  update homebase.tasks set assigned_to = m1, updated_at = now() + interval '8 seconds' where id = a1;
  update homebase.tasks set deleted_at = now(), updated_at = now() + interval '8 seconds' where id = a2;
  perform pg_temp.als_server();
  perform pg_temp.pruefe(homebase.push_read_now(g2, jetzt, x -> 'news') -> 0 -> 'news' = '[]'::jsonb, '575 inzwischen gelöscht oder anders zugeteilt: nichts');
  -- Termin, einzelner Tag und Beitritt
  x := jsonb_build_array(jsonb_build_object('household_id', h, 'kind', 'event', 'ref', e2, 'day', null, 'moved', false, 'actor', n1),
    jsonb_build_object('household_id', h, 'kind', 'event', 'ref', e4, 'day', tag + 1, 'moved', true, 'actor', n4),
    jsonb_build_object('household_id', h, 'kind', 'member', 'ref', m3, 'day', null, 'moved', false, 'actor', n3),
    jsonb_build_object('household_id', gen_random_uuid(), 'kind', 'event', 'ref', e2, 'day', null, 'moved', false, 'actor', n1));
  r := homebase.push_read_now(g2, jetzt, x) -> 0 -> 'news';
  perform pg_temp.pruefe(jsonb_array_length(r) = 3 and r -> 0 ->> 'title' = 'Ohne Personen' and r -> 1 ->> 'title' = 'Training lang' and (r -> 1 ->> 'moved')::boolean and r -> 1 ->> 'by' is null
    and r -> 2 ->> 'title' = 'Robin', '576 in der Reihenfolge, Name nur von Mitgliedern');
  perform pg_temp.pruefe(homebase.push_read_now(g1, jetzt, x) -> 0 -> 'news' -> 0 ->> 'title' = 'Robin', '577 Termine ohne mich nennt die Meldung nicht');

  -- Erinnerung übernehmen: je Beginn einmal
  x := jsonb_build_array(jsonb_build_object('event_id', e5, 'starts_at', '2027-01-12T18:30'));
  perform pg_temp.pruefe(homebase.push_claim(n2, now(), x) = x and homebase.push_claim(n2, now(), x) = '[]'::jsonb and homebase.push_claim(n1, now() - interval '1 second', x) = x, '578 je Person und Beginn einmal');
  perform pg_temp.pruefe(homebase.push_claim(n2, now(), jsonb_build_array(jsonb_build_object('event_id', e5, 'starts_at', '2027-01-12T19:00'))) <> '[]'::jsonb, '579 verlegt: noch einmal');
  perform homebase.push_release(n2, now(), false, true);
  perform pg_temp.pruefe(homebase.push_claim(n2, now(), x) = x and homebase.push_claim(n1, now(), x) = '[]'::jsonb, '580 freigegeben wird nur die eigene');

  -- Rückgängig, zurückgesetzte Tage, Erledigtes und Vergangenes
  perform pg_temp.neues();
  perform pg_temp.als_neu(1);
  update homebase.calendar_events set starts_on = tag + 5, ends_on = tag + 5, updated_at = now() + interval '9 seconds' where id = e2;
  execute 'reset role';
  x := (select jsonb_agg(to_jsonb(n)) from homebase_private.push_news n where n.user_id = n2);
  perform pg_temp.als_server();
  perform pg_temp.pruefe(homebase.push_read_now(g2, jetzt, x) -> 0 -> 'news' -> 0 ->> 'starts_on' = (tag + 5)::text and homebase.push_read_now(g2, jetzt + interval '30 days', x) -> 0 -> 'news' = '[]'::jsonb, '581 verlegt: der neue Tag, aber nicht mehr, wenn er vorbei ist');
  perform pg_temp.als_neu(1);
  update homebase.calendar_events set starts_on = tag + 3, ends_on = tag + 3, updated_at = now() + interval '10 seconds' where id = e2;
  execute 'reset role';
  x := (select jsonb_agg(to_jsonb(n)) from homebase_private.push_news n where n.user_id = n2);
  perform pg_temp.als_server();
  perform pg_temp.pruefe(jsonb_array_length(x) = 1 and homebase.push_read_now(g2, jetzt, x) -> 0 -> 'news' = '[]'::jsonb, '582 verlegt und rückgängig: nichts');
  perform pg_temp.neues();
  perform pg_temp.als_neu(1);
  update homebase.calendar_event_changes set deleted_at = now(), updated_at = now() + interval '9 seconds' where id = c1;
  execute 'reset role';
  x := (select jsonb_agg(to_jsonb(n)) from homebase_private.push_news n where n.user_id = n2);
  perform pg_temp.als_server();
  r := homebase.push_read_now(g2, jetzt, x) -> 0 -> 'news';
  perform pg_temp.pruefe(jsonb_array_length(r) = 1 and r -> 0 ->> 'title' = 'Training' and (r -> 0 ->> 'moved')::boolean and r -> 0 ->> 'starts_on' = (tag + 1)::text, '583 verlegter Tag wieder wie die Serie');
  perform pg_temp.neues();
  perform pg_temp.als_neu(1);
  update homebase.calendar_event_changes set deleted_at = null, updated_at = now() + interval '10 seconds' where id = c1;
  perform pg_temp.neues();
  perform pg_temp.als_neu(1);
  update homebase.calendar_events set title = 'Training neu', updated_at = now() + interval '11 seconds' where id = e4;
  update homebase.calendar_event_changes set deleted_at = now(), updated_at = now() + interval '11 seconds' where id = c1;
  update homebase.calendar_events set title = 'Training', updated_at = now() + interval '12 seconds' where id = e4;
  update homebase.calendar_event_changes set deleted_at = null, updated_at = now() + interval '12 seconds' where id = c1;
  perform pg_temp.pruefe(pg_temp.neues() = '', '584 fällt der Tag mit der Serie weg oder kommt mit ihr zurück: nichts');
  perform pg_temp.als_neu(1);
  update homebase.tasks set assigned_to = m2, updated_at = now() + interval '9 seconds' where id = a1;
  insert into homebase.task_completions (id, household_id, task_id, due_on, completed_at, completed_by) values (gen_random_uuid(), h, a1, tag - 7, now(), m1);
  execute 'reset role';
  x := (select jsonb_agg(to_jsonb(n)) from homebase_private.push_news n where n.user_id = n2);
  perform pg_temp.als_server();
  perform pg_temp.pruefe(jsonb_array_length(homebase.push_read_now(g2, jetzt, x) -> 0 -> 'news') = 1, '585 offene Aufgabe, auch mit Häkchen aus der Zeit, als sie sich wiederholte');
  perform pg_temp.als_neu(1);
  insert into homebase.task_completions (id, household_id, task_id, completed_at, completed_by) values (gen_random_uuid(), h, a1, now(), m1);
  perform pg_temp.als_server();
  perform pg_temp.pruefe(homebase.push_read_now(g2, jetzt, x) -> 0 -> 'news' = '[]'::jsonb, '586 schon erledigt: nichts');

  -- Abgelaufene Anmeldung, zweiter Faktor, Konto löschen
  execute 'reset role';
  update homebase_private.push_news set created_at = now() - interval '4 minutes', sent_at = null where user_id = n2;
  update auth.sessions set not_after = now() - interval '1 second' where id = g2;
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_news_due() d where d.user_id = n2) and homebase.push_read_now(g2, jetzt, '[]') is null, '587 abgelaufene Anmeldung bekommt nichts');
  update auth.sessions set not_after = null where id = g2;
  insert into homebase_private.push_reminded values (n2, e5, '2027-01-13', now()) on conflict do nothing;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  fp := pg_temp.abdruck(array[h], n2);
  perform homebase_private.delete_account(n2);
  insert into homebase_private.push_sent select distinct d.user_id, tag from homebase_private.push_devices d on conflict do nothing;
  perform homebase_private.push_tick();
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.push_news where user_id = n2) and not exists (select 1 from homebase_private.push_reminded where user_id = n2)
    and exists (select 1 from homebase_private.push_reminded where user_id = n1), '588 Konto löschen nimmt alles mit, spätestens beim nächsten Lauf');
  perform pg_temp.pruefe(fp = pg_temp.abdruck(array[h], n2), '589 und sonst nichts');
  perform set_config('request.jwt.claims', '', true);
end $$;

-- -----------------------------------------------------------------------------------------------------
-- 0030: Verwaiste Dateien. Eigene Testnutzer: 1 (Eigentümerin), 2 (Mitglied, wird entfernt)
-- -----------------------------------------------------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', ('30303030-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated',
  'test-datei-' || n || '@homebase.invalid', '{}', '{}', now(), now() from generate_series(1, 2) n;

do $$
declare
  d1 uuid := '30303030-0000-4000-8000-000000000001';
  d2 uuid := '30303030-0000-4000-8000-000000000002';
  h  uuid := gen_random_uuid();   -- bleibt
  g  uuid := gen_random_uuid();   -- wird gelöscht
  m2 uuid := gen_random_uuid();
  i1 uuid := extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989', h || ':item:milch');
  -- in Gebrauch: Artikel, gelöschter Artikel, Kategorie, Lagerort, Rezept, Notiz (Foto und Aufnahme), private Notiz; dann gelöscht: Kategorie,
  -- Lagerort, Rezept; zuletzt ein Foto im gemeinsamen Ordner, das nur eine private Notiz nennt („andere Fassung“)
  b  text[] := array[h || '/einkauf/' || gen_random_uuid() || '.webp', h || '/einkauf/' || gen_random_uuid() || '.jpg', h || '/einkauf/' || gen_random_uuid() || '.png',
    h || '/vorrat/' || gen_random_uuid() || '.webp', h || '/rezepte/' || gen_random_uuid() || '.webp', h || '/notizen/' || gen_random_uuid() || '.webp',
    h || '/notizen/' || gen_random_uuid() || '.webm', h || '/privat/' || d1 || '/' || gen_random_uuid() || '.m4a',
    h || '/einkauf/' || gen_random_uuid() || '.webp', h || '/vorrat/' || gen_random_uuid() || '.webp', h || '/rezepte/' || gen_random_uuid() || '.webp', h || '/notizen/' || gen_random_uuid() || '.webp'];
  -- verwaist: nie genannt, nur in gelöschter Notiz, privat und nie genannt
  w  text[] := array[h || '/einkauf/' || gen_random_uuid() || '.webp', h || '/notizen/' || gen_random_uuid() || '.webp', h || '/privat/' || d1 || '/' || gen_random_uuid() || '.webp'];
  p2 text := h || '/privat/' || d2 || '/' || gen_random_uuid() || '.webp';        -- private Notiz von 2
  gb text := g || '/einkauf/' || gen_random_uuid() || '.webp';                   -- Artikel im gelöschten Haushalt
  fremd text[] := array['30303030/irgendwas.webp', h || '/andere/' || gen_random_uuid() || '.webp', h || '/einkauf/foto.webp'];
  alle text[]; f text; cu text; karte text; r jsonb; fp jsonb; frei text[];
begin
  perform pg_temp.als(d1);
  perform homebase.create_household(h, 'Dateien');
  perform homebase.create_household(g, 'Dateien weg');
  execute 'reset role';
  insert into homebase.household_members (id, household_id, user_id, role) values (m2, h, d2, 'member');
  insert into storage.objects (bucket_id, name) select 'homebase-files', unnest(b || w || p2 || gb || fremd);
  insert into homebase.items (id, household_id, name, name_key, image_path, deleted_at) values (i1, h, 'Milch', 'milch', b[1], null), (extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989', h || ':item:brot'), h, 'Brot', 'brot', b[2], now()), (extensions.uuid_generate_v5('ecd33c1c-5ade-4ca4-a89b-fcc43ad3a989', g || ':item:eier'), g, 'Eier', 'eier', gb, null);
  insert into homebase.categories (id, household_id, name, icon, image_path, deleted_at) values (gen_random_uuid(), h, 'Obst', 'apple', b[3], null), (gen_random_uuid(), h, 'Alt', 'apple', b[9], now());
  insert into homebase.storage_locations (id, household_id, name, icon, image_path, image_taken_at, deleted_at) values (gen_random_uuid(), h, 'Keller', 'box', b[4], now(), null), (gen_random_uuid(), h, 'Alt', 'box', b[10], now(), now());
  insert into homebase.recipes (id, household_id, title, servings, image_path, deleted_at) values (gen_random_uuid(), h, 'Suppe', 4, b[5], null), (gen_random_uuid(), h, 'Alt', 4, b[11], now());
  insert into homebase.notes (id, household_id, created_by, title, body_md, visibility, deleted_at) values
    (gen_random_uuid(), h, d1, 'Ausflug', 'Text' || chr(10) || '![Foto](datei:' || b[6] || ')' || chr(10) || '![Aufnahme](datei:' || b[7] || ')', 'household', null),
    (gen_random_uuid(), h, d1, 'Nur ich', '![Aufnahme](datei:' || b[8] || ')' || chr(10) || '![Foto](datei:' || b[12] || ')', 'private', null),
    (gen_random_uuid(), h, d2, 'Nur zwei', '![Foto](datei:' || p2 || ')', 'private', null),
    (gen_random_uuid(), h, d1, 'Weg', '![Foto](datei:' || w[2] || ')', 'household', now());
  alle := b || w || p2 || gb || fremd;

  select array(select x from homebase_private.orphan_files_now() x where x = any (alle) order by x) into frei;
  perform pg_temp.pruefe(frei = array(select unnest(w) x order by x), '590 verwaist ist genau, was niemand nennt; unbekannte Namen nie');
  delete from homebase_private.orphan_files;   -- auch echte Vermerke, damit keine echte fällige Datei mitspielt; der rollback bringt sie zurück
  delete from homebase_private.push_tickets;
  delete from net.http_request_queue where url like '%homebase-clean-files';
  fp := pg_temp.abdruck('{}', gen_random_uuid());
  perform homebase_private.clean_files_tick();
  perform pg_temp.pruefe((select count(*) = 3 and bool_and(since = now() and name = any (w)) from homebase_private.orphan_files where name = any (alle)), '591 vermerkt mit heutigem Datum');
  perform pg_temp.pruefe(not exists (select 1 from net.http_request_queue where url like '%homebase-clean-files') and not exists (select 1 from homebase_private.push_tickets), '592 vor Ablauf der Frist kein Aufruf');

  -- Haushalt gelöscht, Person entfernt
  update homebase.households set deleted_at = now(), updated_at = now() + interval '1 second' where id = g;
  update homebase.household_members set deleted_at = now(), updated_at = now() + interval '2 seconds' where id = m2;
  perform homebase_private.clean_files_tick();
  perform pg_temp.pruefe((select array_agg(name order by name) from homebase_private.orphan_files where name = any (alle)) = array(select unnest(w || p2 || gb) x order by x), '593 dazu gelöschter Haushalt und privater Ordner der entfernten Person');
  perform pg_temp.pruefe(fp - 'households' - 'household_members' = pg_temp.abdruck('{}', gen_random_uuid()) - 'households' - 'household_members', '594 Vermerken ändert keinen Eintrag und keine Datei');

  -- Wieder dabei und wieder in Gebrauch: Vermerk weg, die Frist beginnt später von vorn
  update homebase_private.orphan_files set since = now() - interval '89 days' where name = any (alle);
  update homebase.household_members set deleted_at = null, updated_at = now() + interval '3 seconds' where id = m2;
  update homebase.items set image_path = w[1], updated_at = now() + interval '4 seconds' where id = i1;
  perform homebase_private.clean_files_tick();
  perform pg_temp.pruefe(not exists (select 1 from homebase_private.orphan_files where name in (p2, w[1])) and (select since = now() from homebase_private.orphan_files where name = b[1])
    and (select since = now() - interval '89 days' from homebase_private.orphan_files where name = w[2]), '595 wieder in Gebrauch: Vermerk weg, die übrigen behalten ihr Datum');
  perform pg_temp.pruefe(not exists (select 1 from net.http_request_queue where url like '%homebase-clean-files'), '596 nach 89 Tagen noch nichts');
  update homebase.items set image_path = b[1], updated_at = now() + interval '5 seconds' where id = i1;
  update homebase.household_members set deleted_at = now(), updated_at = now() + interval '6 seconds' where id = m2;
  perform homebase_private.clean_files_tick();
  perform pg_temp.pruefe((select count(*) = 2 and bool_and(since = now()) from homebase_private.orphan_files where name in (p2, w[1])) and not exists (select 1 from homebase_private.orphan_files where name = b[1]), '597 die Frist beginnt von vorn');

  -- Nach 90 Tagen: genau ein Aufruf mit Karte
  update homebase_private.orphan_files set since = now() - interval '90 days' where name = any (w || gb);
  perform homebase_private.clean_files_tick();
  select convert_from(q.body, 'UTF8')::jsonb ->> 'ticket' into karte from net.http_request_queue q
   where q.url = 'https://wjaefsxhantlwhcxauwh.supabase.co/functions/v1/homebase-clean-files';
  perform pg_temp.pruefe(karte ~ '^[0-9a-f]{64}$' and (select count(*) = 1 and bool_and(hash = sha256(convert_to(karte, 'UTF8')) and expires_at <= now() + interval '2 minutes') from homebase_private.push_tickets),
    '598 die Karte steht nur als Prüfsumme da');
  perform pg_temp.pruefe((select command = 'select homebase_private.clean_files_tick()' and schedule = '17 3 * * 0' from cron.job where jobname = 'homebase-clean-files'), '599 im Zeitplan steht nur der Aufruf');

  -- Niemand aus der App kommt heran, der Server nur über die Karte
  foreach f in array array['select count(*) from homebase_private.orphan_files', 'delete from homebase_private.orphan_files', 'select homebase_private.orphan_files_now()', 'select homebase_private.clean_files_tick()',
      'select homebase_private.clean_files_begin(''' || karte || ''')', 'select homebase.clean_files_begin(''' || karte || ''')'] loop
    foreach cu in array array['authenticated', 'anon', 'service_role'] loop
      continue when cu = 'service_role' and f like '%begin%';
      perform pg_temp.als(d1);
      perform set_config('role', cu, true);
      begin
        execute f;
        raise exception 'FEHLER: 600 % darf nicht: %', cu, f;
      exception when insufficient_privilege then null;
      end;
      execute 'reset role';
    end loop;
  end loop;
  perform pg_temp.pruefe((select relrowsecurity from pg_class where oid = 'homebase_private.orphan_files'::regclass), '601 RLS ist an');
  perform pg_temp.als_server();
  foreach f in array array['', repeat('0', 64), upper(karte), null] loop
    begin
      perform homebase.clean_files_begin(f);
      raise exception 'FEHLER: 602 falsche Karte';
    exception when insufficient_privilege then null;
    end;
  end loop;
  execute 'reset role';

  -- Kurz vor dem Löschen noch einmal geprüft: w[1] ist inzwischen wieder in Gebrauch, p2 noch in der Frist
  update homebase.items set image_path = w[1], updated_at = now() + interval '7 seconds' where id = i1;
  perform pg_temp.als_server();
  r := homebase.clean_files_begin(karte);
  execute 'reset role';
  perform pg_temp.pruefe((select array_agg(e order by e) from jsonb_array_elements_text(r) e where e = any (alle)) = array(select unnest(array[w[2], w[3], gb]) x order by x), '603 genannt wird nur, was fällig und jetzt noch verwaist ist');
  perform pg_temp.als_server();
  begin
    perform homebase.clean_files_begin(karte);
    raise exception 'FEHLER: 604 eine Karte gilt nur einmal';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  insert into homebase_private.push_tickets values (sha256(convert_to('alt', 'UTF8')), now() - interval '1 second');
  perform pg_temp.als_server();
  begin
    perform homebase.clean_files_begin('alt');
    raise exception 'FEHLER: 605 abgelaufene Karte';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- Höchstens 100 je Lauf, die ältesten zuerst
  insert into storage.objects (bucket_id, name) select 'homebase-files', h || '/einkauf/' || gen_random_uuid() || '.webp' from generate_series(1, 120);
  perform homebase_private.clean_files_tick();
  update homebase_private.orphan_files set since = now() - interval '91 days' where since = now() and name like h || '/einkauf/%';
  update homebase_private.orphan_files set since = now() - interval '95 days' where name = w[2];
  insert into homebase_private.push_tickets values (sha256(convert_to('neu', 'UTF8')), now() + interval '1 minute');
  perform pg_temp.als_server();
  r := homebase.clean_files_begin('neu');
  execute 'reset role';
  perform pg_temp.pruefe(jsonb_array_length(r) = 100 and r ->> 0 = w[2], '606 höchstens 100 je Lauf, die ältesten zuerst');
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Wächter: Kommt eine Spalte mit Dateipfaden dazu, muss sie auch in orphan_files_now stehen, sonst gälten ihre Dateien als verwaist
do $$
declare t text; n integer;
begin
  for t in select distinct a.attrelid::regclass || '.' || a.attname from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
             where c.conrelid::regclass::text like 'homebase.%' and pg_get_constraintdef(c.oid) ~ '(storage_household|note_file)' and a.attname <> 'household_id'
           union select table_schema || '.' || table_name || '.' || column_name from information_schema.columns where table_schema = 'homebase' and column_name ~ '(image|photo|foto|file|path|audio)' and data_type <> 'timestamp with time zone'
  loop
    perform pg_temp.pruefe(pg_get_functiondef('homebase_private.orphan_files_now()'::regprocedure) ~ ('from ' || replace(split_part(t, '.', 1) || '.' || split_part(t, '.', 2), '.', '\.') || ' x where x\.' || split_part(t, '.', 3) || ' = o\.name'), '607 fehlt beim Aufräumen: ' || t);
  end loop;
  -- Jede Spalte jeder Tabelle, echte und erfundene Daten: Keine Datei, die als „nirgends genannt“ gilt, steht irgendwo mit vollem Pfad
  for t in select table_name from information_schema.tables where table_schema = 'homebase' and table_type = 'BASE TABLE' loop
    execute format('select count(*) from homebase.%I x join homebase_private.orphan_files_now() f on strpos(to_jsonb(x)::text, f) > 0
      where exists (select 1 from homebase.households h where h.id::text = split_part(f, ''/'', 1) and h.deleted_at is null) and split_part(f, ''/'', 2) <> ''privat''
        and not (%L = ''notes'' and to_jsonb(x) ->> ''deleted_at'' is not null)', t, t) into n;
    perform pg_temp.pruefe(n = 0, '608 als verwaist gezählt, aber genannt in ' || t);
  end loop;
end $$;

select 'Alle 608 Rechte-Tests bestanden' as ergebnis;

rollback;

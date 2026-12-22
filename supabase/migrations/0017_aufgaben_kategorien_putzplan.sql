-- =====================================================================================================
-- 0017 Kategorien für Aufgaben und Putzplan (Phase 5b)
-- Konzept: docs/DATENBANK.md Abschnitt 5 („Aufgaben und Putzplan“).
--
-- Entscheidungen:
--   * EIN System statt zwei: Kategorien (Haushalt, Ausbildung …) und Bereiche des Putzplans (Küche, Bad …) stehen in
--     derselben Tabelle. cleaning_area = true heißt „gehört zum Putzplan“. Eine Aufgabe hat höchstens eine Kategorie;
--     sie steht genau dann im Putzplan, wenn ihre Kategorie ein Bereich ist.
--   * Kategorien gehören dem Haushalt und sind für alle Mitglieder sichtbar. Auch private Aufgaben dürfen sie nutzen;
--     welche private Aufgabe welche Kategorie hat, sieht nur, wer die Aufgabe angelegt hat.
--   * Gelöschte Kategorie: Aufgaben bleiben unverändert, die App behandelt sie als „ohne Kategorie“ (wie bei den
--     Prioritäten). „Rückgängig“ stellt deshalb alles wieder her.
--   * repeat_mode: leer = fester Rhythmus (wie bisher), 'after_done' = nächster Termin ab dem Tag des Erledigens.
--     Nur ohne Wochentage und ohne festen Monatstag, die ergeben dabei keinen Sinn.
--   * rotation: „reihum“, Mitgliedschaften in ihrer Reihenfolge (mindestens 2). Wer gerade dran ist, steht weiter in
--     assigned_to. Der Erledigt-Eintrag merkt sich in assigned_to, wer dran WAR (fürs Zurücknehmen und den Verlauf).
--   * Neue Spalten an tasks und task_completions dürfen leer sein, und der Server räumt unpassende Kombinationen auf,
--     statt sie abzulehnen: Sonst blieben Änderungen von Geräten mit älterer App-Version dauerhaft im Upload hängen.
--
-- Geändert wird Bestehendes nur so: tasks bekommt drei leere Spalten, task_completions eine, und zwei Funktionen
-- (tasks_guard, delete_account) werden erweitert. Vorhandene Zeilen und ihre Zeitstempel bleiben unverändert.
-- Nicht berührt: Haushalte, Mitglieder, Einladungen, Profile, Einkauf, Vorrat, Bilder, alle Regeln (RLS) von 0016.
-- =====================================================================================================


-- -----------------------------------------------------------------------------------------------------
-- 1) Kategorien
-- -----------------------------------------------------------------------------------------------------
create table homebase.task_categories (
  id                uuid primary key,                  -- Vorlagen: feste ID aus der App (UUID v5)
  household_id      uuid not null references homebase.households (id) on delete cascade,
  name              text not null check (char_length(name) between 1 and 50),
  sort_order        integer not null default 0,
  icon              text check (char_length(icon) <= 40),
  color             text not null default 'grau'       -- Name eines Design-Tokens, wie bei den Prioritäten (0006)
                      check (color in ('rot', 'orange', 'gelb', 'gruen', 'blau', 'lila', 'grau')),
  cleaning_area     boolean not null default false,    -- Bereich im Putzplan
  created_by        uuid not null default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default clock_timestamp(),
  unique (household_id, id)
);

create index task_categories_household_sync_idx on homebase.task_categories (household_id, server_updated_at);
create index task_categories_created_by_idx     on homebase.task_categories (created_by);

create trigger task_categories_sync before insert or update on homebase.task_categories
  for each row execute function homebase_private.sync_before_write('household_id', 'created_by', 'created_at');

revoke all on homebase.task_categories from public, anon, authenticated;
grant select, insert, update on homebase.task_categories to authenticated;   -- KEIN delete (Entfernen = deleted_at)
grant all on homebase.task_categories to service_role;

alter table homebase.task_categories enable row level security;

create policy "task_categories: lesen" on homebase.task_categories for select to authenticated
  using ( (select homebase_private.is_household_member(household_id)) );
create policy "task_categories: anlegen" on homebase.task_categories for insert to authenticated
  with check ( (select homebase_private.can_write(household_id)) and created_by = (select auth.uid()) );
create policy "task_categories: ändern" on homebase.task_categories for update to authenticated
  using      ( (select homebase_private.can_write(household_id)) )
  with check ( (select homebase_private.can_write(household_id)) );

create trigger realtime_insert after insert on homebase.task_categories
  referencing new table as changed_rows for each statement execute function homebase_private.notify_household_rows();
create trigger realtime_update after update on homebase.task_categories
  referencing new table as changed_rows for each statement execute function homebase_private.notify_household_rows();


-- -----------------------------------------------------------------------------------------------------
-- 2) Neue Spalten (alle dürfen leer sein; Verweise nur in den EIGENEN Haushalt)
-- -----------------------------------------------------------------------------------------------------
alter table homebase.tasks
  add column category_id uuid,
  add column repeat_mode text check (repeat_mode in ('after_done')),
  add column rotation    uuid[],
  add constraint tasks_category_fk foreign key (household_id, category_id)
    references homebase.task_categories (household_id, id),
  add constraint tasks_ab_erledigung check (
    repeat_mode is null or (recurrence is not null and recurrence !~ '(BYDAY|BYMONTHDAY)=')),
  add constraint tasks_reihum check (
    rotation is null or (recurrence is not null and visibility = 'household' and cardinality(rotation) between 2 and 50));

alter table homebase.task_completions
  add column assigned_to uuid,                         -- wer an der Reihe war (completed_by = wer es gemacht hat)
  add constraint task_completions_assigned_fk foreign key (household_id, assigned_to)
    references homebase.household_members (household_id, id);

create index tasks_category_idx            on homebase.tasks (household_id, category_id);
create index task_completions_assigned_idx on homebase.task_completions (household_id, assigned_to);


-- -----------------------------------------------------------------------------------------------------
-- 3) tasks_guard (0016), erweitert: neue Felder leeren bzw. aufräumen. Der Schutz von „Nur für mich“ ist wörtlich
--    derselbe. „create or replace“ behält Trigger und Rechte.
-- -----------------------------------------------------------------------------------------------------
create or replace function homebase_private.tasks_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  sent homebase.tasks := new;
  hid  uuid := new.household_id;
begin
  if tg_op = 'INSERT' then
    -- Gemeinsam angelegt und privat gestellt, bevor sie je hochgeladen war: Inhalt gar nicht erst speichern
    if new.moved_to_private then
      new.title := '–';
      new.notes := null;
      new.due_on := null;
      new.due_time := null;
      new.recurrence := null;
      new.assigned_to := null;
      new.category_id := null;
      new.deleted_at := coalesce(new.deleted_at, now());
    end if;
  else
    -- „Konto löschen“ (0015) muss created_by auch hier übergeben können
    if coalesce((select auth.role()), '') = 'service_role' then
      return new;
    end if;
    hid := old.household_id;   -- der Haushalt steht fest (setzt danach der Sync-Trigger durch)

    if old.moved_to_private
       or (old.visibility = 'household' and new.visibility = 'private')
       -- Privat stellen darf nur, wer die Aufgabe angelegt hat (auch gegen eine alte oder manipulierte App)
       or (new.moved_to_private and old.created_by is distinct from (select auth.uid())) then
      -- Änderung verwerfen, aber als angenommen gelten lassen (ältere Fassungen verwirft weiter der Sync-Trigger)
      new := old;
      new.updated_at := sent.updated_at;
    elsif new.moved_to_private then
      -- Privat stellen gewinnt immer, auch gegen eine neuere Änderung. Inhalt bleibt, wie ihn die anderen schon kennen.
      -- War die Zeile auf dem Server noch privat (offline gemeinsam und gleich wieder privat), bleibt sie es: nur löschen
      new := old;
      new.moved_to_private := old.visibility = 'household';
      new.deleted_at := coalesce(sent.deleted_at, now());
      new.updated_at := greatest(sent.updated_at, old.updated_at);
    end if;
  end if;

  -- Neu in 0017: Unpassendes aufräumen statt ablehnen (ältere App-Versionen kennen diese Felder nicht)
  if new.recurrence is null then
    new.repeat_mode := null;
  elsif new.repeat_mode is not null then
    -- Die App von 5a hängt beim Speichern immer Wochentag bzw. Monatstag an, auch wenn nur die Notiz geändert wurde.
    -- Deshalb bleibt „ab Erledigung“ und der Zusatz fällt weg. Die neue App leert repeat_mode selbst, wenn man Tage wählt.
    new.recurrence := regexp_replace(new.recurrence, ';(BYDAY|BYMONTHDAY)=[^;]*', '', 'g');
  end if;
  if new.recurrence is null or new.visibility = 'private' then
    new.rotation := null;
  end if;
  if new.rotation is not null then
    -- Nur Mitgliedschaften dieses Haushalts, jede einmal, Reihenfolge bleibt. Weniger als zwei = nicht reihum
    new.rotation := (
      select array_agg(x.id order by x.pos)
        from (select m.id, min(r.pos) as pos
                from unnest(new.rotation) with ordinality as r (id, pos)
                join homebase.household_members m on m.id = r.id and m.household_id = hid
               group by m.id) x);
    if coalesce(cardinality(new.rotation), 0) < 2 then
      new.rotation := null;
    end if;
  end if;
  return new;
end;
$$;


-- -----------------------------------------------------------------------------------------------------
-- 4) Konto löschen (0015/0016) kennt die neue Tabelle: Kategorien im gemeinsamen Haushalt werden übergeben.
--    Einzige Änderung: 'task_categories' in der Liste. In rotation stehen Mitgliedschaften, keine Konten; die App
--    überspringt ehemalige Mitglieder.
-- -----------------------------------------------------------------------------------------------------
create or replace function homebase_private.delete_account(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  h      record;
  others homebase.household_members[];
  heir   uuid;
  tbl    text;
  files  jsonb;
begin
  -- Nur mit Server-Rechten: Sonst hielte der Sync-Trigger created_by und user_id fest (0001)
  if coalesce((select auth.role()), '') <> 'service_role' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  -- Konto zuerst sperren: Gleichzeitige Uploads anderer Geräte dieses Kontos warten und scheitern danach.
  -- Blockieren sich beide gegenseitig, bricht Postgres einen ab; dann ist nichts gelöscht, neuer Versuch klappt
  perform 1 from auth.users u where u.id = p_user for update;
  if not found then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  -- Betroffene Haushalte sperren (feste Reihenfolge), damit sich Rollen währenddessen nicht ändern
  perform 1 from homebase.households hh
   where hh.id in (select x.household_id from homebase_private.account_households(p_user) x)
   order by hh.id for update;

  files := homebase_private.account_deletion_files(p_user);  -- bricht ab, wenn gesperrt ('last_owner')

  for h in select * from homebase_private.account_households(p_user) loop
    if h.action = 'delete' then
      -- Frühere Mitglieder merken: Ihre Geräte sollen noch erfahren, dass der Haushalt weg ist
      others := array(select m from homebase.household_members m
                       where m.household_id = h.household_id and m.user_id <> p_user);
      delete from homebase.households where id = h.household_id;  -- cascade: Mitglieder und alle Inhalte
      if cardinality(others) > 0 then
        insert into homebase.households (id, name, created_by, deleted_at)
          values (h.household_id, 'Gelöschter Haushalt', others[1].user_id, now());
        insert into homebase.household_members (id, household_id, user_id, role, created_by, created_at, updated_at, deleted_at)
          select o.id, o.household_id, o.user_id, o.role, o.user_id, o.created_at, o.updated_at, coalesce(o.deleted_at, now())
            from unnest(others) o;
      end if;
    else
      -- Haushalt bleibt: Als Ersteller tritt der dienstälteste aktive Eigentümer an die Stelle des Kontos
      select m.user_id into heir from homebase.household_members m
       where m.household_id = h.household_id and m.user_id <> p_user
       order by (m.deleted_at is null and m.role = 'owner') desc, (m.deleted_at is null) desc, m.created_at, m.id
       limit 1;

      update homebase.households set created_by = heir where id = h.household_id and created_by = p_user;
      -- Private Aufgaben des Kontos endgültig löschen, nie übergeben (cascade: ihre Erledigt-Einträge)
      delete from homebase.tasks
       where household_id = h.household_id and created_by = p_user and visibility = 'private';

      -- Bewusst eine feste Liste: Fehlt hier eine neue Tabelle, schlägt das Löschen unten sichtbar fehl.
      -- Tabellen mit privaten Zeilen (visibility) müssen diese hier VORHER löschen, nicht übergeben!
      foreach tbl in array array['household_members', 'categories', 'stores', 'items', 'shopping_lists',
        'shopping_list_entries', 'shopping_priorities', 'storage_locations', 'pantry_stock', 'pantry_minimums',
        'tasks', 'task_completions', 'task_categories'] loop
        execute format('update homebase.%I set created_by = $1 where household_id = $2 and created_by = $3', tbl)
          using heir, h.household_id, p_user;
      end loop;
      update homebase.shopping_list_entries set checked_by = null
       where household_id = h.household_id and checked_by = p_user;

      -- Offene Einladungen zurückziehen; die Notiz an der eigenen Einladung („für …“) entfernen
      update homebase.household_invitations set revoked_at = now()
       where household_id = h.household_id and created_by = p_user and used_at is null and revoked_at is null;
      update homebase.household_invitations set label = null
       where household_id = h.household_id and used_by = p_user;

      update homebase.household_members
         set user_id = null, display_name = null,
             account_deleted_at = case when deleted_at is null then now() end,
             deleted_at = coalesce(deleted_at, now()),
             updated_at = greatest(now(), updated_at + interval '1 millisecond')
       where household_id = h.household_id and user_id = p_user;
    end if;
  end loop;

  delete from homebase_private.invitation_attempts where key = 'user:' || p_user::text;
  -- cascade: Profil und Sitzungen. Verweist noch etwas auf das Konto, bricht hier ALLES ab.
  delete from auth.users where id = p_user;
  return files;
end;
$$;

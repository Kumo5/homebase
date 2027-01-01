-- =====================================================================================================
-- 0030: Verwaiste Fotos und Aufnahmen aufräumen (docs/VISION.md 6.14)
--
-- Einmal in der Woche vermerkt die Datenbank Dateien im Speicher homebase-files, die niemand mehr braucht. Ist eine wieder in Gebrauch, fällt
-- der Vermerk weg. Erst nach 90 Tagen mit Vermerk ruft sie die Serverfunktion homebase-clean-files auf. Die bekommt nur Dateien genannt,
-- die auch in diesem Augenblick verwaist sind, höchstens 100 je Lauf. Löschen kann nur die Serverfunktion, über die Speicher-Schnittstelle.
--
-- Geändert wird an Bestehendem NICHTS: keine vorhandene Tabelle, Zeile, Datei, Regel (RLS), Funktion und kein Trigger.
-- Neu: eine gesperrte Merkliste, vier Funktionen, ein Eintrag im Zeitplan. Die Einmal-Karten kommen aus der Tabelle von 0028.
-- =====================================================================================================

-- 1) Merkliste: seit wann eine Datei verwaist ist. Gesperrt für App und Server-Rolle ---------------------------
create table homebase_private.orphan_files (
  name  text primary key,
  since timestamptz not null default now()
);
revoke all on homebase_private.orphan_files from public, anon, authenticated, service_role;
alter table homebase_private.orphan_files enable row level security;


-- 2) Was ist gerade verwaist? Im Zweifel nichts: Namen, die nicht genau dem Muster der App entsprechen, kommen nie vor ----
-- shortcut: sucht je Datei in allen Notizen; bei Tausenden Dateien und langen Notizen zu langsam für die Schnittstelle, dann Pfade vorher herausziehen.
-- Dauert es zu lange, wird nur nichts gelöscht.
create function homebase_private.orphan_files_now()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
    from storage.objects o
   where o.bucket_id = 'homebase-files'
     and coalesce(homebase_private.storage_household(o.name), homebase_private.note_file_household(o.name)) is not null
     and (
       -- a) Den Haushalt gibt es nicht mehr
       not exists (select 1 from homebase.households h where h.id::text = split_part(o.name, '/', 1) and h.deleted_at is null)
       -- b) Privater Ordner einer Person, die nicht mehr dabei ist
       or (homebase_private.note_file_owner(o.name) is not null
           and not exists (select 1 from homebase.household_members m
                            where m.household_id::text = split_part(o.name, '/', 1)
                              and m.user_id = homebase_private.note_file_owner(o.name) and m.deleted_at is null))
       -- c) Kein Eintrag nennt sie. Gelöschte Einträge zählen als Verweis, gelöschte Notizen nicht (docs/SYNC.md 7a)
       or not (exists (select 1 from homebase.items x where x.image_path = o.name)
            or exists (select 1 from homebase.categories x where x.image_path = o.name)
            or exists (select 1 from homebase.storage_locations x where x.image_path = o.name)
            or exists (select 1 from homebase.recipes x where x.image_path = o.name)
            or exists (select 1 from homebase.notes x where x.deleted_at is null and strpos(x.body_md, o.name) > 0))
     );
$$;


-- 3) Der wöchentliche Lauf: Vermerke nachführen und, wenn eine Frist um ist, die Serverfunktion anstoßen -----------
create function homebase_private.clean_files_tick()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  names  text[] := array(select homebase_private.orphan_files_now());
  ticket text;
begin
  delete from homebase_private.orphan_files f where f.name <> all (names);
  insert into homebase_private.orphan_files (name) select unnest(names) on conflict do nothing;
  if not exists (select 1 from homebase_private.orphan_files f where f.since <= now() - interval '90 days') then
    return;
  end if;
  ticket := encode(extensions.gen_random_bytes(32), 'hex');
  insert into homebase_private.push_tickets (hash, expires_at) values (sha256(convert_to(ticket, 'UTF8')), now() + interval '2 minutes');
  perform net.http_post(
    url := 'https://wjaefsxhantlwhcxauwh.supabase.co/functions/v1/homebase-clean-files',
    body := jsonb_build_object('ticket', ticket),
    timeout_milliseconds := 60000);
end;
$$;


-- 4) Für die Serverfunktion (nur service_role): Karte einlösen, fällige Dateien nennen, jede frisch geprüft ----------
create function homebase_private.clean_files_begin(p_ticket text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from homebase_private.push_tickets where hash = sha256(convert_to(p_ticket, 'UTF8')) and expires_at > now();
  if not found then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(d.name), '[]')
      from (select f.name
              from homebase_private.orphan_files f
             where f.since <= now() - interval '90 days'
               and f.name in (select homebase_private.orphan_files_now())
             order by f.since, f.name
             limit 100) d
  );
end;
$$;

-- Zugang für die Serverfunktion (die Schnittstelle kennt nur das Schema homebase)
create function homebase.clean_files_begin(p_ticket text) returns jsonb language sql volatile set search_path = ''
as $$ select homebase_private.clean_files_begin(p_ticket); $$;


-- 5) Rechte: erst alles sperren, dann gezielt öffnen ---------------------------------------------------------------
revoke execute on function
  homebase_private.orphan_files_now(), homebase_private.clean_files_tick(),
  homebase_private.clean_files_begin(text), homebase.clean_files_begin(text)
from public, anon, authenticated, service_role;
grant execute on function homebase_private.clean_files_begin(text), homebase.clean_files_begin(text) to service_role;
-- orphan_files_now und clean_files_tick: niemand. Sie laufen nur in der Datenbank


-- 6) Zeitplan: sonntags um 3:17 Uhr (UTC). Der erste Lauf gleich jetzt vermerkt nur, damit die Frist heute beginnt -------------
select cron.schedule('homebase-clean-files', '17 3 * * 0', 'select homebase_private.clean_files_tick()');
select homebase_private.clean_files_tick();

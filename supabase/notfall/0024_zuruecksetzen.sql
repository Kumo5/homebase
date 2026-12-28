-- =====================================================================================================
-- Notfall: stellt den Stand vor 0024_absichern genau wieder her. Ändert keine Daten.
-- Nur ausführen, wenn 0024 Probleme macht. Schon zurückgezogene Einladungen bleiben zurückgezogen.
-- NUR GÜLTIG, solange 0024 die letzte Migration ist.
-- =====================================================================================================
begin;
drop trigger household_members_revoke_invitations on homebase.household_members;
drop function homebase_private.revoke_open_invitations();
alter table homebase.profiles drop constraint profiles_settings_size;

create or replace function homebase_private.create_invitation(p_household_id uuid, p_role homebase.household_role,
                                                   p_days integer, p_label text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid      uuid := (select auth.uid());
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  -- 32 Zeichen, ohne 0/O und 1/I
  bytes    bytea;
  code     text := '';
  clean    text := nullif(btrim(coalesce(p_label, '')), '');
  inv_id   uuid;
  expires  timestamptz;
  i        integer;
begin
  if uid is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;
  if not homebase_private.is_household_owner(p_household_id) then
    raise exception 'not_owner' using errcode = '42501';
  end if;
  if homebase_private.is_personal_household(p_household_id) then
    raise exception 'personal_household' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('member', 'guest') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  if p_days is null or p_days not in (1, 7, 30) then
    raise exception 'invalid_days' using errcode = '22023';
  end if;
  if clean is not null and char_length(clean) > 50 then
    raise exception 'invalid_label' using errcode = '22023';
  end if;
  if (select count(*) from homebase.household_invitations v
       where v.household_id = p_household_id and v.used_at is null and v.revoked_at is null
         and v.expires_at > now()) >= 20 then
    raise exception 'too_many_invitations' using errcode = '54000';
  end if;

  -- 12 zufällige Zeichen: 256 ist durch 32 teilbar, also gleich verteilt
  bytes := extensions.gen_random_bytes(12);
  for i in 0..11 loop
    code := code || substr(alphabet, get_byte(bytes, i) % 32 + 1, 1);
  end loop;
  expires := now() + make_interval(days => p_days);

  insert into homebase.household_invitations (household_id, role, code_hash, label, created_by, expires_at)
    values (p_household_id, p_role, homebase_private.invitation_code_hash(code), clean, uid, expires)
    returning id into inv_id;
  return jsonb_build_object('id', inv_id, 'code', code, 'expires_at', expires);
end;
$$;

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
commit;

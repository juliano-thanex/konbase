-- One layer name per location (16 Dec 2026).
-- Several drawings can sit in one location (folder), and their layers show as one list under it,
-- so a layer name (ignoring case and spaces) may only be used once across the drawings in a location.
-- Checked when a layer is added or renamed, and when a drawing is moved into a location.

create or replace function private.layers_unique_in_location()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  f uuid;
begin
  select folder_id into f from public.markups where id = new.markup_id;
  if f is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('layers:' || f::text));
  if exists (
    select 1
    from public.layers l
    join public.markups m on m.id = l.markup_id
    where m.folder_id = f
      and l.id <> new.id
      and lower(btrim(l.name)) = lower(btrim(new.name))
  ) then
    raise exception 'There is already a % layer in this location.', btrim(new.name) using errcode = '23505';
  end if;
  return new;
end;
$$;

create or replace function private.markups_unique_layers_on_move()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.folder_id is null or new.folder_id is not distinct from old.folder_id then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('layers:' || new.folder_id::text));
  if exists (
    select 1
    from public.layers mine
    join public.layers other on lower(btrim(other.name)) = lower(btrim(mine.name))
    join public.markups m on m.id = other.markup_id
    where mine.markup_id = new.id
      and m.folder_id = new.folder_id
      and m.id <> new.id
  ) then
    raise exception 'That location already has a layer with the same name as one on this drawing.' using errcode = '23505';
  end if;
  return new;
end;
$$;

drop trigger if exists layers_unique_in_location on public.layers;
create trigger layers_unique_in_location
  before insert or update of name, markup_id on public.layers
  for each row execute function private.layers_unique_in_location();

drop trigger if exists markups_unique_layers_on_move on public.markups;
create trigger markups_unique_layers_on_move
  before update of folder_id on public.markups
  for each row execute function private.markups_unique_layers_on_move();

revoke all on function private.layers_unique_in_location() from public, anon, authenticated;
revoke all on function private.markups_unique_layers_on_move() from public, anon, authenticated;

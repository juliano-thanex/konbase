-- RFI tracker (16 Dec 2026): RFIs, their numbered updates (the notes trail) and update attachments.
-- Status and days open are never stored; the app works them out from the dates (UK "today").
-- Access, as agreed with Juliano: members read and download reports, Can mark adds, edits, closes and
-- reopens, only admins delete. People edit only their own updates, and an edited update is marked.
-- Attachments go in the private "files" bucket under {project_id}/rfi/{rfi_id}/..., so the existing
-- storage rules apply (members read, Can mark adds, admins overwrite and delete).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.rfis (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  ref text not null check (length(trim(ref)) between 1 and 30),
  subject text not null check (length(trim(subject)) between 1 and 200),
  description text check (length(description) <= 5000),
  -- Who owes the answer right now, like Engineer or Architect. Changes as the RFI goes back and forth.
  with_party text check (length(trim(with_party)) between 1 and 60),
  issued_on date not null default (now() at time zone 'Europe/London')::date,
  required_on date,
  closed_on date check (closed_on is null or closed_on >= issued_on),
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index rfis_project_idx on public.rfis (project_id);
-- One RFI per Ref in a project, ignoring case and spaces at the ends.
create unique index rfis_ref_unique on public.rfis (project_id, lower(trim(ref)));

create table public.rfi_updates (
  id uuid primary key default gen_random_uuid(),
  rfi_id uuid not null references public.rfis on delete cascade,
  -- 1, 2, 3... per RFI, given by the database. The latest has the highest number.
  number int not null default 0,
  body text not null default '' check (length(body) <= 5000),
  edited_at timestamptz,
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now(),
  unique (rfi_id, number)
);
create index rfi_updates_rfi_idx on public.rfi_updates (rfi_id);

create table public.rfi_files (
  id uuid primary key default gen_random_uuid(),
  update_id uuid not null references public.rfi_updates on delete cascade,
  name text not null check (length(trim(name)) between 1 and 200),
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now()
);
create index rfi_files_update_idx on public.rfi_files (update_id);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create function private.rfi_project(p_rfi_id uuid) returns uuid
language sql stable security definer set search_path = ''
as $$ select project_id from public.rfis where id = p_rfi_id; $$;

create function private.rfi_update_project(p_update_id uuid) returns uuid
language sql stable security definer set search_path = ''
as $$ select r.project_id from public.rfi_updates u join public.rfis r on r.id = u.rfi_id where u.id = p_update_id; $$;

create function private.rfi_update_author(p_update_id uuid) returns uuid
language sql stable security definer set search_path = ''
as $$ select created_by from public.rfi_updates where id = p_update_id; $$;

revoke all on function private.rfi_project(uuid), private.rfi_update_project(uuid), private.rfi_update_author(uuid) from public, anon;
grant execute on function private.rfi_project(uuid), private.rfi_update_project(uuid), private.rfi_update_author(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Who added it and when cannot be faked or rewritten (same as marks, photos and files).
create trigger rfis_stamp_author before insert or update on public.rfis for each row execute function private.stamp_author();
create trigger rfi_updates_stamp_author before insert or update on public.rfi_updates for each row execute function private.stamp_author();
create trigger rfi_files_stamp_author before insert or update on public.rfi_files for each row execute function private.stamp_author();

-- Nothing moves to another parent.
create trigger rfis_keep_parent before update on public.rfis for each row execute function private.keep_parent('project_id');
create trigger rfi_updates_keep_parent before update on public.rfi_updates for each row execute function private.keep_parent('rfi_id', 'number');
create trigger rfi_files_keep_parent before update on public.rfi_files for each row execute function private.keep_parent('update_id', 'storage_path');

create function private.rfis_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger rfis_touch before update on public.rfis for each row execute function private.rfis_touch();

-- Updates are numbered 1, 2, 3 per RFI. The RFI row is locked so two people saving at once get different numbers.
-- A changed body marks the update "edited"; nobody can set or clear that mark by hand.
create function private.rfi_updates_number() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform 1 from public.rfis where id = new.rfi_id for update;
    select coalesce(max(number), 0) + 1 into new.number from public.rfi_updates where rfi_id = new.rfi_id;
    new.edited_at := null;
  elsif new.body is distinct from old.body then
    new.edited_at := now();
  else
    new.edited_at := old.edited_at;
  end if;
  return new;
end;
$$;
revoke all on function private.rfi_updates_number() from public, anon, authenticated;
create trigger rfi_updates_number before insert or update on public.rfi_updates for each row execute function private.rfi_updates_number();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.rfis enable row level security;
create policy "members read rfis" on public.rfis for select to authenticated using (private.is_member(project_id));
create policy "editors add rfis" on public.rfis for insert to authenticated with check (private.can_edit(project_id));
create policy "editors update rfis" on public.rfis for update to authenticated
  using (private.can_edit(project_id)) with check (private.can_edit(project_id));
create policy "admins delete rfis" on public.rfis for delete to authenticated using (private.is_owner(project_id));

alter table public.rfi_updates enable row level security;
create policy "members read rfi updates" on public.rfi_updates for select to authenticated
  using (private.is_member(private.rfi_project(rfi_id)));
create policy "editors add rfi updates" on public.rfi_updates for insert to authenticated
  with check (private.can_edit(private.rfi_project(rfi_id)));
-- Only your own update, and only while you can still edit the project.
create policy "authors edit own rfi updates" on public.rfi_updates for update to authenticated
  using (created_by = (select auth.uid()) and private.can_edit(private.rfi_project(rfi_id)))
  with check (created_by = (select auth.uid()) and private.can_edit(private.rfi_project(rfi_id)));
create policy "admins delete rfi updates" on public.rfi_updates for delete to authenticated
  using (private.is_owner(private.rfi_project(rfi_id)));

alter table public.rfi_files enable row level security;
create policy "members read rfi files" on public.rfi_files for select to authenticated
  using (private.is_member(private.rfi_update_project(update_id)));
-- Files go on your own update, and the stored file must sit inside the same project.
create policy "authors add rfi files" on public.rfi_files for insert to authenticated
  with check (
    private.can_edit(private.rfi_update_project(update_id))
    and private.rfi_update_author(update_id) = (select auth.uid())
    and private.path_project(storage_path) = private.rfi_update_project(update_id)
  );
create policy "admins delete rfi files" on public.rfi_files for delete to authenticated
  using (private.is_owner(private.rfi_update_project(update_id)));

revoke truncate, references, trigger on public.rfis, public.rfi_updates, public.rfi_files from authenticated;

-- ---------------------------------------------------------------------------
-- The list: each RFI with its latest update and how many updates it has.
-- ---------------------------------------------------------------------------

create view public.rfi_list with (security_invoker = true) as
select
  r.*,
  coalesce(c.update_count, 0) as update_count,
  l.body as latest_body,
  l.created_at as latest_at
from public.rfis r
left join lateral (select count(*)::int as update_count from public.rfi_updates u where u.rfi_id = r.id) c on true
left join lateral (
  select u.body, u.created_at from public.rfi_updates u where u.rfi_id = r.id order by u.number desc limit 1
) l on true;
revoke all on public.rfi_list from anon, authenticated;
grant select on public.rfi_list to authenticated;

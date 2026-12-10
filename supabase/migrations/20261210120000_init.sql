-- Konbase initial schema (docs/data-model.md)
-- Project > Markup (one drawing page) > Layers > Marks, with photos and files per mark.

-- Helpers live in a private schema so they are not exposed through the API.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  location text,
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.project_members (
  project_id uuid not null references public.projects on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_members_user_idx on public.project_members (user_id);

create table public.markups (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  reference text not null check (length(trim(reference)) > 0),
  pdf_path text not null,
  page_number int not null default 1 check (page_number >= 1),
  page_width numeric,
  page_height numeric,
  preview_path text,
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now()
);
create index markups_project_idx on public.markups (project_id);

create table public.layers (
  id uuid primary key default gen_random_uuid(),
  markup_id uuid not null references public.markups on delete cascade,
  name text not null check (length(trim(name)) > 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  unique (markup_id, name)
);

create table public.marks (
  id uuid primary key default gen_random_uuid(),
  layer_id uuid not null references public.layers on delete cascade,
  name text not null check (length(trim(name)) > 0),
  status text not null default 'in_progress' check (status in ('in_progress', 'done')),
  shape_type text not null check (shape_type in ('box', 'square', 'circle', 'shape', 'line', 'arrow', 'pen', 'text')),
  geometry jsonb not null, -- PDF user space, never screen pixels
  label_text text,
  pour_date date,
  notes text,
  status_changed_at timestamptz,
  status_changed_by uuid references auth.users,
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index marks_layer_idx on public.marks (layer_id);
create index marks_recent_idx on public.marks (greatest(created_at, updated_at) desc);

create table public.mark_photos (
  id uuid primary key default gen_random_uuid(),
  mark_id uuid not null references public.marks on delete cascade,
  storage_path text not null,
  taken_at timestamptz,
  width int,
  height int,
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now()
);
create index mark_photos_mark_idx on public.mark_photos (mark_id);

create table public.mark_files (
  id uuid primary key default gen_random_uuid(),
  mark_id uuid not null references public.marks on delete cascade,
  name text not null check (length(trim(name)) > 0),
  storage_path text not null,
  mime_type text,
  size_bytes bigint,
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now()
);
create index mark_files_mark_idx on public.mark_files (mark_id);

-- Indexes on remaining foreign keys
create index projects_created_by_idx on public.projects (created_by);
create index markups_created_by_idx on public.markups (created_by);
create index marks_created_by_idx on public.marks (created_by);
create index marks_status_changed_by_idx on public.marks (status_changed_by);
create index mark_photos_created_by_idx on public.mark_photos (created_by);
create index mark_files_created_by_idx on public.mark_files (created_by);

-- ---------------------------------------------------------------------------
-- Access helpers (security definer, so policies do not recurse)
-- ---------------------------------------------------------------------------

create function private.project_role(p_project_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select role from public.project_members
  where project_id = p_project_id and user_id = (select auth.uid());
$$;

create function private.is_member(p_project_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.project_role(p_project_id) is not null;
$$;

create function private.can_edit(p_project_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(private.project_role(p_project_id) in ('owner', 'member'), false);
$$;

create function private.is_owner(p_project_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(private.project_role(p_project_id) = 'owner', false);
$$;

create function private.markup_project(p_markup_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select project_id from public.markups where id = p_markup_id;
$$;

create function private.layer_project(p_layer_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select m.project_id from public.layers l join public.markups m on m.id = l.markup_id
  where l.id = p_layer_id;
$$;

create function private.mark_project(p_mark_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select m.project_id from public.marks k
  join public.layers l on l.id = k.layer_id
  join public.markups m on m.id = l.markup_id
  where k.id = p_mark_id;
$$;

-- Storage paths start with the project id: {project_id}/{markup_id}/...
create function private.path_project(p_name text)
returns uuid
language plpgsql immutable set search_path = ''
as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when invalid_text_representation then
  return null;
end;
$$;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- The creator of a project becomes its owner.
create function private.add_project_owner()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.created_by is not null then
    insert into public.project_members (project_id, user_id, role)
    values (new.id, new.created_by, 'owner')
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger projects_add_owner
after insert on public.projects
for each row execute function private.add_project_owner();

-- Keep updated_at and status_changed_* in step on marks.
create function private.marks_touch()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    new.status_changed_at := now();
    new.status_changed_by := auth.uid();
  end if;
  return new;
end;
$$;

create trigger marks_touch
before insert or update on public.marks
for each row execute function private.marks_touch();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.markups enable row level security;
alter table public.layers enable row level security;
alter table public.marks enable row level security;
alter table public.mark_photos enable row level security;
alter table public.mark_files enable row level security;

-- projects
create policy "members read projects" on public.projects
  for select to authenticated
  using (private.is_member(id) or created_by = (select auth.uid()));
create policy "signed-in users create projects" on public.projects
  for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy "editors update projects" on public.projects
  for update to authenticated
  using (private.can_edit(id)) with check (private.can_edit(id));
create policy "owners delete projects" on public.projects
  for delete to authenticated
  using (private.is_owner(id));

-- project_members: everyone in a project sees who is in it; only owners manage it.
create policy "members read members" on public.project_members
  for select to authenticated
  using (private.is_member(project_id));
create policy "owners add members" on public.project_members
  for insert to authenticated
  with check (private.is_owner(project_id));
create policy "owners change members" on public.project_members
  for update to authenticated
  using (private.is_owner(project_id)) with check (private.is_owner(project_id));
create policy "owners remove members" on public.project_members
  for delete to authenticated
  using (private.is_owner(project_id));

-- markups
create policy "members read markups" on public.markups
  for select to authenticated using (private.is_member(project_id));
create policy "editors add markups" on public.markups
  for insert to authenticated with check (private.can_edit(project_id));
create policy "editors update markups" on public.markups
  for update to authenticated using (private.can_edit(project_id)) with check (private.can_edit(project_id));
create policy "editors delete markups" on public.markups
  for delete to authenticated using (private.can_edit(project_id));

-- layers
create policy "members read layers" on public.layers
  for select to authenticated using (private.is_member(private.markup_project(markup_id)));
create policy "editors add layers" on public.layers
  for insert to authenticated with check (private.can_edit(private.markup_project(markup_id)));
create policy "editors update layers" on public.layers
  for update to authenticated
  using (private.can_edit(private.markup_project(markup_id)))
  with check (private.can_edit(private.markup_project(markup_id)));
create policy "editors delete layers" on public.layers
  for delete to authenticated using (private.can_edit(private.markup_project(markup_id)));

-- marks
create policy "members read marks" on public.marks
  for select to authenticated using (private.is_member(private.layer_project(layer_id)));
create policy "editors add marks" on public.marks
  for insert to authenticated with check (private.can_edit(private.layer_project(layer_id)));
create policy "editors update marks" on public.marks
  for update to authenticated
  using (private.can_edit(private.layer_project(layer_id)))
  with check (private.can_edit(private.layer_project(layer_id)));
create policy "editors delete marks" on public.marks
  for delete to authenticated using (private.can_edit(private.layer_project(layer_id)));

-- mark_photos
create policy "members read photos" on public.mark_photos
  for select to authenticated using (private.is_member(private.mark_project(mark_id)));
create policy "editors add photos" on public.mark_photos
  for insert to authenticated with check (private.can_edit(private.mark_project(mark_id)));
create policy "editors update photos" on public.mark_photos
  for update to authenticated
  using (private.can_edit(private.mark_project(mark_id)))
  with check (private.can_edit(private.mark_project(mark_id)));
create policy "editors delete photos" on public.mark_photos
  for delete to authenticated using (private.can_edit(private.mark_project(mark_id)));

-- mark_files
create policy "members read files" on public.mark_files
  for select to authenticated using (private.is_member(private.mark_project(mark_id)));
create policy "editors add files" on public.mark_files
  for insert to authenticated with check (private.can_edit(private.mark_project(mark_id)));
create policy "editors update files" on public.mark_files
  for update to authenticated
  using (private.can_edit(private.mark_project(mark_id)))
  with check (private.can_edit(private.mark_project(mark_id)));
create policy "editors delete files" on public.mark_files
  for delete to authenticated using (private.can_edit(private.mark_project(mark_id)));

-- ---------------------------------------------------------------------------
-- Views (security_invoker, so they follow the table policies above)
-- ---------------------------------------------------------------------------

-- Feeds the Latest list: every mark, newest first.
create view public.latest_marks with (security_invoker = true) as
select
  k.id,
  k.name,
  k.status,
  k.pour_date,
  k.created_at,
  k.updated_at,
  greatest(k.created_at, k.updated_at) as last_activity_at,
  l.id as layer_id,
  l.name as layer_name,
  m.id as markup_id,
  m.reference,
  m.project_id,
  (select p.storage_path from public.mark_photos p
     where p.mark_id = k.id order by p.created_at desc limit 1) as latest_photo_path,
  (select count(*) from public.mark_photos p where p.mark_id = k.id) as photo_count,
  (select count(*) from public.mark_files f where f.mark_id = k.id) as file_count
from public.marks k
join public.layers l on l.id = k.layer_id
join public.markups m on m.id = l.markup_id
order by greatest(k.created_at, k.updated_at) desc;

-- Per markup progress for the All markups list.
create view public.markup_progress with (security_invoker = true) as
select
  m.id as markup_id,
  m.project_id,
  count(k.id) filter (where k.status = 'done') as done_count,
  count(k.id) filter (where k.status = 'in_progress') as in_progress_count,
  count(k.id) as total_count
from public.markups m
left join public.layers l on l.markup_id = m.id
left join public.marks k on k.layer_id = l.id
group by m.id, m.project_id;

-- ---------------------------------------------------------------------------
-- Storage: private buckets, paths start with {project_id}/
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('drawings', 'drawings', false, 104857600, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp']),
  ('photos',   'photos',   false, 20971520,  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']),
  ('files',    'files',    false, 52428800,  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do nothing;

create policy "members read konbase objects" on storage.objects
  for select to authenticated
  using (bucket_id in ('drawings', 'photos', 'files') and private.is_member(private.path_project(name)));
create policy "editors upload konbase objects" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('drawings', 'photos', 'files') and private.can_edit(private.path_project(name)));
create policy "editors update konbase objects" on storage.objects
  for update to authenticated
  using (bucket_id in ('drawings', 'photos', 'files') and private.can_edit(private.path_project(name)))
  with check (bucket_id in ('drawings', 'photos', 'files') and private.can_edit(private.path_project(name)));
create policy "editors delete konbase objects" on storage.objects
  for delete to authenticated
  using (bucket_id in ('drawings', 'photos', 'files') and private.can_edit(private.path_project(name)));

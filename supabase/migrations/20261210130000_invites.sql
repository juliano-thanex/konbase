-- Invites and people on a project.
-- Roles in the app: owner = Admin (manages people), member = Can mark, viewer = Can view.

create table public.project_invites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  email text not null check (email = lower(trim(email)) and position('@' in email) > 1),
  role text not null default 'member' check (role in ('owner', 'member', 'viewer')),
  invited_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now(),
  unique (project_id, email)
);
create index project_invites_email_idx on public.project_invites (email);
alter table public.project_invites enable row level security;

create policy "members read invites" on public.project_invites
  for select to authenticated using (private.is_member(project_id));
create policy "admins add invites" on public.project_invites
  for insert to authenticated with check (private.is_owner(project_id) and invited_by = (select auth.uid()));
create policy "admins change invites" on public.project_invites
  for update to authenticated using (private.is_owner(project_id)) with check (private.is_owner(project_id));
create policy "admins cancel invites" on public.project_invites
  for delete to authenticated using (private.is_owner(project_id));

-- Turn the signed-in person's invites into memberships. Called after sign in.
create function public.accept_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := lower((select auth.jwt()) ->> 'email');
  v_count integer;
begin
  if v_uid is null or v_email is null or v_email = '' then
    return 0;
  end if;
  insert into public.project_members (project_id, user_id, role)
  select i.project_id, v_uid, i.role from public.project_invites i where i.email = v_email
  on conflict (project_id, user_id) do nothing;
  get diagnostics v_count = row_count;
  delete from public.project_invites where email = v_email;
  return v_count;
end;
$$;
revoke execute on function public.accept_invites() from public, anon;
grant execute on function public.accept_invites() to authenticated;

-- People on a project with their email, for members of that project only.
create function public.project_people(p_project_id uuid)
returns table (user_id uuid, email text, role text, is_me boolean, joined_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, u.email::text, m.role, m.user_id = (select auth.uid()), m.created_at
  from public.project_members m
  join auth.users u on u.id = m.user_id
  where m.project_id = p_project_id
    and private.is_member(p_project_id)
  order by m.created_at;
$$;
revoke execute on function public.project_people(uuid) from public, anon;
grant execute on function public.project_people(uuid) to authenticated;

-- A project always keeps at least one admin.
create function private.keep_an_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner')
     and exists (select 1 from public.projects p where p.id = old.project_id)
     and not exists (
       select 1 from public.project_members m
       where m.project_id = old.project_id and m.role = 'owner' and m.user_id <> old.user_id
     ) then
    raise exception 'A project needs at least one admin' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger project_members_keep_admin
  before update or delete on public.project_members
  for each row execute function private.keep_an_admin();

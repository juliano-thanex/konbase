-- Companies own projects. People join a company, then get access to some of its projects.
-- Company roles: admin = every project in the company, manages people and projects; member = only the projects they are given.
-- Project roles are unchanged: owner = Admin, member = Can mark, viewer = Can view.

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now()
);
create index companies_created_by_idx on public.companies (created_by);

create table public.company_members (
  company_id uuid not null references public.companies on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);
create index company_members_user_idx on public.company_members (user_id);

create table public.company_invites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies on delete cascade,
  email text not null check (email = lower(trim(email)) and position('@' in email) > 1),
  role text not null default 'member' check (role in ('admin', 'member')),
  invited_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now(),
  unique (company_id, email)
);
create index company_invites_email_idx on public.company_invites (email);
create index company_invites_invited_by_idx on public.company_invites (invited_by);

alter table public.projects add column company_id uuid references public.companies on delete cascade;
create index projects_company_idx on public.projects (company_id);

-- Existing projects: one company per creator, named after their email domain.
do $$
declare r record; v_company uuid;
begin
  for r in
    select distinct p.created_by as uid, u.email
    from public.projects p join auth.users u on u.id = p.created_by
    where p.company_id is null
  loop
    insert into public.companies (name, created_by)
    values (initcap(split_part(split_part(r.email, '@', 2), '.', 1)), r.uid)
    returning id into v_company;
    update public.projects set company_id = v_company where created_by = r.uid and company_id is null;
    insert into public.company_members (company_id, user_id, role) values (v_company, r.uid, 'admin');
  end loop;
  insert into public.company_members (company_id, user_id, role)
  select distinct p.company_id, m.user_id, 'member'
  from public.project_members m join public.projects p on p.id = m.project_id
  where p.company_id is not null
  on conflict do nothing;
end $$;
alter table public.projects alter column company_id set not null;

-- ---------------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------------

create function private.company_role(p_company_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select role from public.company_members
  where company_id = p_company_id and user_id = (select auth.uid());
$$;

create function private.is_company_member(p_company_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$ select private.company_role(p_company_id) is not null; $$;

create function private.is_company_admin(p_company_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(private.company_role(p_company_id) = 'admin', false); $$;

-- Company admins are admins on every project in their company.
create or replace function private.project_role(p_project_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.projects p
      join public.company_members c on c.company_id = p.company_id
      where p.id = p_project_id and c.user_id = (select auth.uid()) and c.role = 'admin'
    ) then 'owner'
    else (
      select m.role from public.project_members m
      join public.projects p on p.id = m.project_id
      join public.company_members c on c.company_id = p.company_id and c.user_id = m.user_id
      where m.project_id = p_project_id and m.user_id = (select auth.uid())
    )
  end;
$$;

-- For the app: the signed-in person's role on a project.
create function public.my_project_role(p_project_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$ select private.project_role(p_project_id); $$;
revoke execute on function public.my_project_role(uuid) from public, anon;
grant execute on function public.my_project_role(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- The creator of a company becomes its admin.
create function private.add_company_admin()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.created_by is not null then
    insert into public.company_members (company_id, user_id, role)
    values (new.id, new.created_by, 'admin') on conflict do nothing;
  end if;
  return new;
end;
$$;
create trigger companies_add_admin after insert on public.companies
for each row execute function private.add_company_admin();

-- Anyone put on a project joins its company as a member.
create function private.join_project_company()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.company_members (company_id, user_id, role)
  select p.company_id, new.user_id, 'member' from public.projects p where p.id = new.project_id
  on conflict do nothing;
  return new;
end;
$$;
create trigger project_members_join_company before insert on public.project_members
for each row execute function private.join_project_company();

-- Leaving a company takes away its projects too.
create function private.leave_company_projects()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.project_members m using public.projects p
  where p.id = m.project_id and p.company_id = old.company_id and m.user_id = old.user_id;
  return old;
end;
$$;
create trigger company_members_leave_projects after delete on public.company_members
for each row execute function private.leave_company_projects();

-- A company always keeps at least one admin.
create function private.keep_a_company_admin()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role = 'admin'
     and (tg_op = 'DELETE' or new.role <> 'admin')
     and exists (select 1 from public.companies c where c.id = old.company_id)
     and not exists (
       select 1 from public.company_members m
       where m.company_id = old.company_id and m.role = 'admin' and m.user_id <> old.user_id
     ) then
    raise exception 'A company needs at least one admin' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger company_members_keep_admin before update or delete on public.company_members
for each row execute function private.keep_a_company_admin();

-- A project keeps an admin, unless its company has one (company admins run every project).
create or replace function private.keep_an_admin()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner')
     and exists (select 1 from public.projects p where p.id = old.project_id)
     and not exists (
       select 1 from public.project_members m
       where m.project_id = old.project_id and m.role = 'owner' and m.user_id <> old.user_id
     )
     and not exists (
       select 1 from public.projects p
       join public.company_members c on c.company_id = p.company_id
       where p.id = old.project_id and c.role = 'admin' and c.user_id <> old.user_id
     ) then
    raise exception 'A project needs at least one admin' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.companies enable row level security;
alter table public.company_members enable row level security;
alter table public.company_invites enable row level security;

create policy "members read companies" on public.companies for select to authenticated
  using (private.is_company_member(id) or created_by = (select auth.uid()));
create policy "signed-in users create companies" on public.companies for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy "admins rename companies" on public.companies for update to authenticated
  using (private.is_company_admin(id)) with check (private.is_company_admin(id));
create policy "admins delete companies" on public.companies for delete to authenticated
  using (private.is_company_admin(id));

create policy "members read company members" on public.company_members for select to authenticated
  using (private.is_company_member(company_id));
create policy "admins add company members" on public.company_members for insert to authenticated
  with check (private.is_company_admin(company_id));
create policy "admins change company members" on public.company_members for update to authenticated
  using (private.is_company_admin(company_id)) with check (private.is_company_admin(company_id));
create policy "admins remove company members, people leave" on public.company_members for delete to authenticated
  using (private.is_company_admin(company_id) or user_id = (select auth.uid()));

create policy "admins read company invites" on public.company_invites for select to authenticated
  using (private.is_company_admin(company_id));
create policy "admins add company invites" on public.company_invites for insert to authenticated
  with check (private.is_company_admin(company_id) and invited_by = (select auth.uid()));
create policy "admins change company invites" on public.company_invites for update to authenticated
  using (private.is_company_admin(company_id)) with check (private.is_company_admin(company_id));
create policy "admins cancel company invites" on public.company_invites for delete to authenticated
  using (private.is_company_admin(company_id));

-- Only company admins start projects.
drop policy "signed-in users create projects" on public.projects;
create policy "company admins create projects" on public.projects for insert to authenticated
  with check (created_by = (select auth.uid()) and private.is_company_admin(company_id));
drop policy "members read projects" on public.projects;
create policy "members read projects" on public.projects for select to authenticated
  using (private.is_member(id));

-- People leave projects themselves.
drop policy "owners remove members" on public.project_members;
create policy "admins remove members, people leave" on public.project_members for delete to authenticated
  using (private.is_owner(project_id) or user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Functions for the app
-- ---------------------------------------------------------------------------

-- Turn the signed-in person's company and project invites into memberships.
create or replace function public.accept_invites()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text := lower((select auth.jwt()) ->> 'email');
  v_a integer; v_b integer;
begin
  if v_uid is null or v_email is null or v_email = '' then return 0; end if;
  insert into public.company_members (company_id, user_id, role)
  select i.company_id, v_uid, i.role from public.company_invites i where i.email = v_email
  on conflict (company_id, user_id) do update set role = case when excluded.role = 'admin' then 'admin' else public.company_members.role end;
  get diagnostics v_a = row_count;
  delete from public.company_invites where email = v_email;
  insert into public.project_members (project_id, user_id, role)
  select i.project_id, v_uid, i.role from public.project_invites i where i.email = v_email
  on conflict (project_id, user_id) do nothing;
  get diagnostics v_b = row_count;
  delete from public.project_invites where email = v_email;
  return v_a + v_b;
end;
$$;

-- People on a project, including company admins who run it.
drop function public.project_people(uuid);
create function public.project_people(p_project_id uuid)
returns table (user_id uuid, email text, role text, is_me boolean, joined_at timestamptz, company_admin boolean)
language sql stable security definer set search_path = ''
as $$
  with p as (select company_id from public.projects where id = p_project_id),
  admins as (
    select c.user_id, c.created_at from public.company_members c, p
    where c.company_id = p.company_id and c.role = 'admin'
  ),
  everyone as (
    select a.user_id, 'owner'::text as role, a.created_at, true as company_admin from admins a
    union all
    select m.user_id, m.role, m.created_at, false from public.project_members m
    where m.project_id = p_project_id and m.user_id not in (select user_id from admins)
  )
  select e.user_id, u.email::text, e.role, e.user_id = (select auth.uid()), e.created_at, e.company_admin
  from everyone e join auth.users u on u.id = e.user_id
  where private.is_member(p_project_id)
  order by e.company_admin desc, e.created_at;
$$;
revoke execute on function public.project_people(uuid) from public, anon;
grant execute on function public.project_people(uuid) to authenticated;

-- People in a company with their email, for its members.
create function public.company_people(p_company_id uuid)
returns table (user_id uuid, email text, role text, is_me boolean, joined_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select c.user_id, u.email::text, c.role, c.user_id = (select auth.uid()), c.created_at
  from public.company_members c join auth.users u on u.id = c.user_id
  where c.company_id = p_company_id and private.is_company_member(p_company_id)
  order by c.role, c.created_at;
$$;
revoke execute on function public.company_people(uuid) from public, anon;
grant execute on function public.company_people(uuid) to authenticated;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

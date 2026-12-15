-- Company Owner, and fixes from a full permission review (15 Dec 2026).
--
-- Roles in a company: Owner (one person; the creator until they hand it over), Admin, and members
-- who Can mark or Can view on the projects they are given.

-- 1. The Owner -----------------------------------------------------------------------------------
alter table public.companies add column owner_id uuid references auth.users(id);
update public.companies set owner_id = created_by;
alter table public.companies alter column owner_id set not null;
create index companies_owner_idx on public.companies (owner_id);

-- New companies are owned by whoever creates them.
create or replace function private.set_company_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.owner_id := new.created_by;
  return new;
end;
$$;
create trigger companies_set_owner before insert on public.companies
  for each row execute function private.set_company_owner();

create or replace function private.is_company_owner(p_company_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.companies where id = p_company_id and owner_id = (select auth.uid()));
$$;

-- The Owner cannot leave, be removed, or stop being an admin. Hand the company over first.
create or replace function private.protect_company_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.companies c where c.id = old.company_id and c.owner_id = old.user_id)
     and (tg_op = 'DELETE' or new.role <> 'admin' or new.user_id <> old.user_id or new.company_id <> old.company_id) then
    raise exception 'The owner stays in the company. Transfer the company first.' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger company_members_protect_owner before delete or update on public.company_members
  for each row execute function private.protect_company_owner();

-- Only the Owner can hand the company to someone already in it. They become an admin, the old Owner stays an admin.
create or replace function public.transfer_company(p_company_id uuid, p_new_owner uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_company_owner(p_company_id) then
    raise exception 'Only the owner can transfer the company.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.company_members where company_id = p_company_id and user_id = p_new_owner) then
    raise exception 'They need to be in the team first.' using errcode = 'P0001';
  end if;
  update public.company_members set role = 'admin' where company_id = p_company_id and user_id = p_new_owner;
  update public.companies set owner_id = p_new_owner where id = p_company_id;
end;
$$;
revoke all on function public.transfer_company(uuid, uuid) from public, anon;
grant execute on function public.transfer_company(uuid, uuid) to authenticated;

-- Team list now says who the Owner is.
drop function public.company_people(uuid);
create function public.company_people(p_company_id uuid)
returns table (user_id uuid, email text, role text, is_me boolean, is_owner boolean, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.user_id, u.email::text, c.role, c.user_id = (select auth.uid()), c.user_id = co.owner_id, c.created_at
  from public.company_members c
  join auth.users u on u.id = c.user_id
  join public.companies co on co.id = c.company_id
  where c.company_id = p_company_id and private.is_company_member(p_company_id)
  order by (c.user_id = co.owner_id) desc, c.role, c.created_at;
$$;
revoke all on function public.company_people(uuid) from public, anon;
grant execute on function public.company_people(uuid) to authenticated;

-- 2. Companies: only the Owner deletes; admins may rename, nothing else ---------------------------
drop policy "admins delete companies" on public.companies;
create policy "owner deletes company" on public.companies for delete to authenticated
  using (private.is_company_owner(id));
revoke update on public.companies from authenticated;
grant update (name) on public.companies to authenticated;

-- 3. Projects: only company admins change or delete them, and a project never changes company ------
drop policy "editors update projects" on public.projects;
create policy "company admins update projects" on public.projects for update to authenticated
  using (private.is_company_admin(company_id)) with check (private.is_company_admin(company_id));
drop policy "owners delete projects" on public.projects;
create policy "company admins delete projects" on public.projects for delete to authenticated
  using (private.is_company_admin(company_id));

-- 4. Nothing moves to another parent by editing a link column ------------------------------------
create or replace function private.keep_parent()
returns trigger language plpgsql set search_path = '' as $$
declare col text;
begin
  foreach col in array tg_argv loop
    if (to_jsonb(new) ->> col) is distinct from (to_jsonb(old) ->> col) then
      raise exception '% cannot be changed', col using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;
create trigger projects_keep_parent before update on public.projects for each row execute function private.keep_parent('company_id', 'created_by');
create trigger markups_keep_parent before update on public.markups for each row execute function private.keep_parent('project_id');
create trigger layers_keep_parent before update on public.layers for each row execute function private.keep_parent('markup_id');
create trigger marks_keep_parent before update on public.marks for each row execute function private.keep_parent('layer_id');
create trigger mark_photos_keep_parent before update on public.mark_photos for each row execute function private.keep_parent('mark_id', 'storage_path');
create trigger mark_files_keep_parent before update on public.mark_files for each row execute function private.keep_parent('mark_id', 'storage_path');
create trigger company_members_keep_parent before update on public.company_members for each row execute function private.keep_parent('company_id', 'user_id');
create trigger project_members_keep_parent before update on public.project_members for each row execute function private.keep_parent('project_id', 'user_id');

-- 5. Signed-out visitors get nothing; nobody can empty a table -----------------------------------
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke execute on all functions in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke execute on functions from anon;

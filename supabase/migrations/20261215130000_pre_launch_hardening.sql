-- Pre-launch permission review (15 Dec 2026).

-- 1. One level per person: project admins are company admins only. No project-level "owner" rows.
drop trigger if exists project_members_keep_admin on public.project_members;
drop function if exists private.keep_an_admin();
drop trigger if exists projects_add_owner on public.projects;
drop function if exists private.add_project_owner();
update public.project_members set role = 'member' where role = 'owner';
update public.project_invites set role = 'member' where role = 'owner';
alter table public.project_members drop constraint if exists project_members_role_check;
alter table public.project_members add constraint project_members_role_check check (role in ('member', 'viewer'));
alter table public.project_invites drop constraint if exists project_invites_role_check;
alter table public.project_invites add constraint project_invites_role_check check (role in ('member', 'viewer'));

-- 2. A company is seen by its members and its current owner (not by whoever once created it).
drop policy if exists "members read companies" on public.companies;
create policy "members read companies" on public.companies for select to authenticated
  using (private.is_company_member(id) or owner_id = (select auth.uid()));

-- 3. "Added by" and "Status changed by" cannot be faked.
create or replace function private.stamp_author() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce((select auth.uid()), new.created_by);
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
do $$
declare t text;
begin
  foreach t in array array['markups', 'marks', 'mark_photos', 'mark_files'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_stamp_author', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function private.stamp_author()', t || '_stamp_author', t);
  end loop;
end $$;

create or replace function private.marks_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    new.status_changed_at := now();
    new.status_changed_by := coalesce((select auth.uid()), new.status_changed_by);
  else
    new.status_changed_at := old.status_changed_at;
    new.status_changed_by := old.status_changed_by;
  end if;
  return new;
end;
$$;

-- 4. Stored files: only admins can overwrite or delete. Everyone else can only add new files.
drop policy if exists "editors update konbase objects" on storage.objects;
create policy "admins update konbase objects" on storage.objects for update to authenticated
  using (bucket_id = any (array['drawings', 'photos', 'files']) and private.is_owner(private.path_project(name)))
  with check (bucket_id = any (array['drawings', 'photos', 'files']) and private.is_owner(private.path_project(name)));

-- 5. A row can only point at files inside its own project, and a drawing's PDF cannot be swapped.
drop policy if exists "editors add photos" on public.mark_photos;
create policy "editors add photos" on public.mark_photos for insert to authenticated
  with check (private.can_edit(private.mark_project(mark_id)) and private.path_project(storage_path) = private.mark_project(mark_id));
drop policy if exists "editors add files" on public.mark_files;
create policy "editors add files" on public.mark_files for insert to authenticated
  with check (private.can_edit(private.mark_project(mark_id)) and private.path_project(storage_path) = private.mark_project(mark_id));
drop policy if exists "editors add markups" on public.markups;
create policy "editors add markups" on public.markups for insert to authenticated
  with check (
    private.can_edit(project_id)
    and private.path_project(pdf_path) = project_id
    and (preview_path is null or private.path_project(preview_path) = project_id)
  );
drop policy if exists "editors update markups" on public.markups;
create policy "editors update markups" on public.markups for update to authenticated
  using (private.can_edit(project_id))
  with check (private.can_edit(project_id) and (preview_path is null or private.path_project(preview_path) = project_id));
drop trigger if exists markups_keep_parent on public.markups;
create trigger markups_keep_parent before update on public.markups
  for each row execute function private.keep_parent('project_id', 'pdf_path', 'page_number');

-- 6. Pending invites (other people's emails) are seen by admins only.
drop policy if exists "members read invites" on public.project_invites;
create policy "admins read invites" on public.project_invites for select to authenticated using (private.is_owner(project_id));

-- 7. Invites are only accepted by someone who has proved they own the email address.
create or replace function public.accept_invites() returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_a integer; v_b integer;
begin
  select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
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
revoke all on function public.accept_invites() from public, anon;
grant execute on function public.accept_invites() to authenticated;
revoke all on function private.stamp_author() from public, anon, authenticated;

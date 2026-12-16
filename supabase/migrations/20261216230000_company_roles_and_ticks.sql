-- Company roles and tick boxes (agreed 16 Dec 2026).
--
-- One role per person for the whole company: Owner, Admin, Member, Viewer.
--   Owner   companies.owner_id. Everything, always, on every project.
--   Admin   manages people and projects. Every tick starts on (can be taken off).
--   Member  only what is ticked.
--   Viewer  looks only; may download and make reports (ticked, can be taken off).
-- Everyone except the Owner sees only the projects picked for them (project_members).
--
-- The ticks (company_members.perms), the same on every project the person sees:
--   markups.download  Download and reports            (the app hides the buttons; reading is not stopped)
--   markups.add       Add marks, photos and files to their own marks
--   markups.status    Change a mark's status (In progress / Done)
--   markups.others    Change marks other people added
--   markups.drawings  Add drawings, folders and layers, and rename them
--   markups.delete    Delete drawings, layers, marks, photos and files
--   rfi.download      Download and reports
--   rfi.update        Add updates (and files) to RFIs
--   rfi.edit          Add and edit RFIs
--   rfi.status        Close and reopen RFIs
--   rfi.delete        Delete RFIs and updates
--
-- Today's people: Admins keep every tick and are put on every project they see now.
-- The 7 "Can mark" company members start on the Member defaults (downloads and Add marks).

-- 1. Roles and ticks on the company.
create or replace function private.all_perms() returns text[]
language sql immutable set search_path = '' as $$
  select array['markups.download','markups.add','markups.status','markups.others','markups.drawings','markups.delete',
               'rfi.download','rfi.update','rfi.edit','rfi.status','rfi.delete'];
$$;

create or replace function private.default_perms(p_role text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_role
    when 'admin' then private.all_perms()
    when 'member' then array['markups.download','markups.add','rfi.download']
    else array['markups.download','rfi.download']
  end;
$$;

alter table public.company_members drop constraint if exists company_members_role_check;
alter table public.company_invites drop constraint if exists company_invites_role_check;
alter table public.company_members add column perms text[];
alter table public.company_invites add column perms text[];
update public.company_members set perms = private.default_perms(role);
update public.company_invites set perms = private.default_perms(role);

-- A tick left out on insert gets the role's defaults. Changing role to Viewer drops the ticks a Viewer cannot have.
create or replace function private.fill_perms() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.perms is null then new.perms := private.default_perms(new.role); end if;
  if new.role = 'viewer' then new.perms := array(select x from unnest(new.perms) x where x in ('markups.download', 'rfi.download')); end if;
  return new;
end;
$$;
create trigger company_members_fill_perms before insert or update on public.company_members for each row execute function private.fill_perms();
create trigger company_invites_fill_perms before insert or update on public.company_invites for each row execute function private.fill_perms();

alter table public.company_members
  alter column perms set not null,
  add constraint company_members_role_check check (role in ('admin', 'member', 'viewer')),
  add constraint company_members_perms_check check (perms <@ private.all_perms());
alter table public.company_invites
  alter column perms set not null,
  add constraint company_invites_role_check check (role in ('admin', 'member', 'viewer')),
  add constraint company_invites_perms_check check (perms <@ private.all_perms());

-- 2. Projects are picked for everyone, Admins too. Keep what Admins see today.
insert into public.project_members (project_id, user_id, role)
select p.id, c.user_id, 'member' from public.projects p
join public.company_members c on c.company_id = p.company_id and c.role = 'admin'
on conflict (project_id, user_id) do nothing;

-- The role now lives on the company; a project row only says "sees this project".
alter table public.project_members drop column role;
alter table public.project_invites drop column role;

-- Whoever makes a project sees it.
create or replace function private.add_project_creator() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.created_by is not null then
    insert into public.project_members (project_id, user_id) values (new.id, new.created_by) on conflict do nothing;
  end if;
  return new;
end;
$$;
create trigger projects_add_creator after insert on public.projects for each row execute function private.add_project_creator();

-- Invites carry the role and ticks on the company invite; project invites only pick projects.
create or replace function public.accept_invites()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
  v_a integer; v_b integer;
begin
  select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  if v_uid is null or v_email is null or v_email = '' then return 0; end if;
  insert into public.company_members (company_id, user_id, role, perms)
  select i.company_id, v_uid, i.role, i.perms from public.company_invites i where i.email = v_email
  on conflict (company_id, user_id) do nothing;
  get diagnostics v_a = row_count;
  delete from public.company_invites where email = v_email;
  insert into public.project_members (project_id, user_id)
  select i.project_id, v_uid from public.project_invites i where i.email = v_email
  on conflict (project_id, user_id) do nothing;
  get diagnostics v_b = row_count;
  delete from public.project_invites where email = v_email;
  return v_a + v_b;
end;
$$;

-- 3. Who someone is on a project, and what they may do. The one place access is decided.
-- 'owner' for the company Owner on every project; otherwise their company role, only on picked projects.
create or replace function private.project_role(p_project_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when exists (select 1 from public.projects p join public.companies co on co.id = p.company_id
                 where p.id = p_project_id and co.owner_id = (select auth.uid())) then 'owner'
    else (
      select c.role from public.project_members m
      join public.projects p on p.id = m.project_id
      join public.company_members c on c.company_id = p.company_id and c.user_id = m.user_id
      where m.project_id = p_project_id and m.user_id = (select auth.uid())
    )
  end;
$$;

create or replace function private.project_perms(p_project_id uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select case
    when x.r is null then array[]::text[]   -- not on this project
    when x.r = 'owner' then private.all_perms()
    else coalesce((
      select c.perms from public.projects p
      join public.company_members c on c.company_id = p.company_id
      where p.id = p_project_id and c.user_id = (select auth.uid())
    ), array[]::text[])
  end
  from (select private.project_role(p_project_id) as r) x;
$$;

create or replace function private.can(p_project_id uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_perm = any(private.project_perms(p_project_id));
$$;

-- Manages people and the project itself: the Owner, or an Admin who sees this project.
create or replace function private.is_owner(p_project_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.project_role(p_project_id) in ('owner', 'admin'), false);
$$;

-- Old name, still safe if anything calls it.
create or replace function private.can_edit(p_project_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can(p_project_id, 'markups.drawings');
$$;

create or replace function private.mark_author(p_mark_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select created_by from public.marks where id = p_mark_id;
$$;

-- Change this mark: anyone with "others", or its author with "add".
create or replace function private.can_change_mark(p_project_id uuid, p_author uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can(p_project_id, 'markups.others')
    or (private.can(p_project_id, 'markups.add') and p_author = (select auth.uid()));
$$;

-- For the app: my role and ticks on this project.
create or replace function public.my_project_access(p_project_id uuid)
returns table(role text, perms text[]) language sql stable security definer set search_path = '' as $$
  select private.project_role(p_project_id), private.project_perms(p_project_id);
$$;

revoke all on function private.project_perms(uuid), private.can(uuid, text), private.mark_author(uuid),
  private.can_change_mark(uuid, uuid), public.my_project_access(uuid) from public, anon;
grant execute on function private.project_perms(uuid), private.can(uuid, text), private.mark_author(uuid),
  private.can_change_mark(uuid, uuid), public.my_project_access(uuid) to authenticated;

-- 4. Projects: Admins change and delete only projects they see.
drop policy "company admins update projects" on public.projects;
drop policy "company admins delete projects" on public.projects;
create policy "admins update projects" on public.projects for update to authenticated
  using (private.is_owner(id)) with check (private.is_owner(id));
create policy "admins delete projects" on public.projects for delete to authenticated using (private.is_owner(id));

-- Admins change other people, not themselves (the Owner can change anyone but stays Admin).
drop policy "admins change company members" on public.company_members;
create policy "admins change company members" on public.company_members for update to authenticated
  using (private.is_company_admin(company_id) and (user_id <> (select auth.uid()) or private.is_company_owner(company_id)))
  with check (private.is_company_admin(company_id));

-- 5. Markups.
drop policy "admins add folders" on public.folders;
drop policy "admins update folders" on public.folders;
drop policy "admins delete folders" on public.folders;
create policy "drawings tick adds folders" on public.folders for insert to authenticated with check (private.can(project_id, 'markups.drawings'));
create policy "drawings tick updates folders" on public.folders for update to authenticated
  using (private.can(project_id, 'markups.drawings')) with check (private.can(project_id, 'markups.drawings'));
create policy "delete tick deletes folders" on public.folders for delete to authenticated using (private.can(project_id, 'markups.delete'));

drop policy "editors add markups" on public.markups;
drop policy "admins update markups" on public.markups;
drop policy "admins delete markups" on public.markups;
create policy "drawings tick adds markups" on public.markups for insert to authenticated
  with check (private.can(project_id, 'markups.drawings') and private.path_project(pdf_path) = project_id
    and (preview_path is null or private.path_project(preview_path) = project_id));
create policy "drawings tick updates markups" on public.markups for update to authenticated
  using (private.can(project_id, 'markups.drawings'))
  with check (private.can(project_id, 'markups.drawings') and private.path_project(pdf_path) = project_id
    and (preview_path is null or private.path_project(preview_path) = project_id));
create policy "delete tick deletes markups" on public.markups for delete to authenticated using (private.can(project_id, 'markups.delete'));

drop policy "editors add layers" on public.layers;
drop policy "admins update layers" on public.layers;
drop policy "admins delete layers" on public.layers;
create policy "drawings tick adds layers" on public.layers for insert to authenticated with check (private.can(private.markup_project(markup_id), 'markups.drawings'));
create policy "drawings tick updates layers" on public.layers for update to authenticated
  using (private.can(private.markup_project(markup_id), 'markups.drawings')) with check (private.can(private.markup_project(markup_id), 'markups.drawings'));
create policy "delete tick deletes layers" on public.layers for delete to authenticated using (private.can(private.markup_project(markup_id), 'markups.delete'));

drop policy "editors add marks" on public.marks;
drop policy "editors update marks" on public.marks;
drop policy "admins delete marks" on public.marks;
create policy "add tick adds marks" on public.marks for insert to authenticated with check (private.can(private.layer_project(layer_id), 'markups.add'));
create policy "authors and others tick update marks" on public.marks for update to authenticated
  using (private.can_change_mark(private.layer_project(layer_id), created_by) or private.can(private.layer_project(layer_id), 'markups.status'))
  with check (private.can_change_mark(private.layer_project(layer_id), created_by) or private.can(private.layer_project(layer_id), 'markups.status'));
create policy "delete tick deletes marks" on public.marks for delete to authenticated using (private.can(private.layer_project(layer_id), 'markups.delete'));

-- Status needs its own tick. Anything else on someone else's mark needs "others".
create or replace function private.check_mark_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_project uuid := private.layer_project(new.layer_id);
begin
  if (select auth.uid()) is null then return new; end if; -- the database itself, not a person
  if tg_op = 'INSERT' then
    if new.status = 'done' and not private.can(v_project, 'markups.status') then
      raise exception 'You cannot mark this Done' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.status is distinct from old.status and not private.can(v_project, 'markups.status') then
    raise exception 'You cannot change the status' using errcode = '42501';
  end if;
  if (to_jsonb(new) - array['status','status_changed_by','status_changed_at','updated_at'])
     is distinct from (to_jsonb(old) - array['status','status_changed_by','status_changed_at','updated_at'])
     and not private.can_change_mark(v_project, old.created_by) then
    raise exception 'You cannot change this mark' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger marks_check_change before insert or update on public.marks for each row execute function private.check_mark_change();

drop policy "editors add photos" on public.mark_photos;
drop policy "editors update photos" on public.mark_photos;
drop policy "admins delete photos" on public.mark_photos;
create policy "authors and others tick add photos" on public.mark_photos for insert to authenticated
  with check (private.can_change_mark(private.mark_project(mark_id), private.mark_author(mark_id)) and private.path_project(storage_path) = private.mark_project(mark_id));
create policy "authors and others tick update photos" on public.mark_photos for update to authenticated
  using (private.can_change_mark(private.mark_project(mark_id), private.mark_author(mark_id)))
  with check (private.can_change_mark(private.mark_project(mark_id), private.mark_author(mark_id)));
create policy "delete tick deletes photos" on public.mark_photos for delete to authenticated using (private.can(private.mark_project(mark_id), 'markups.delete'));

drop policy "editors add files" on public.mark_files;
drop policy "editors update files" on public.mark_files;
drop policy "admins delete files" on public.mark_files;
create policy "authors and others tick add files" on public.mark_files for insert to authenticated
  with check (private.can_change_mark(private.mark_project(mark_id), private.mark_author(mark_id)) and private.path_project(storage_path) = private.mark_project(mark_id));
create policy "authors and others tick update files" on public.mark_files for update to authenticated
  using (private.can_change_mark(private.mark_project(mark_id), private.mark_author(mark_id)))
  with check (private.can_change_mark(private.mark_project(mark_id), private.mark_author(mark_id)));
create policy "delete tick deletes files" on public.mark_files for delete to authenticated using (private.can(private.mark_project(mark_id), 'markups.delete'));

-- 6. RFI.
drop policy "editors add rfis" on public.rfis;
drop policy "editors update rfis" on public.rfis;
drop policy "admins delete rfis" on public.rfis;
create policy "edit tick adds rfis" on public.rfis for insert to authenticated with check (private.can(project_id, 'rfi.edit'));
create policy "edit or status tick updates rfis" on public.rfis for update to authenticated
  using (private.can(project_id, 'rfi.edit') or private.can(project_id, 'rfi.status'))
  with check (private.can(project_id, 'rfi.edit') or private.can(project_id, 'rfi.status'));
create policy "delete tick deletes rfis" on public.rfis for delete to authenticated using (private.can(project_id, 'rfi.delete'));

-- Closing and reopening needs the status tick; every other field needs the edit tick.
create or replace function private.check_rfi_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then return new; end if;
  if tg_op = 'INSERT' then
    if new.closed_on is not null and not private.can(new.project_id, 'rfi.status') then
      raise exception 'You cannot close RFIs' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.closed_on is distinct from old.closed_on and not private.can(new.project_id, 'rfi.status') then
    raise exception 'You cannot close or reopen RFIs' using errcode = '42501';
  end if;
  if (to_jsonb(new) - array['closed_on','updated_at']) is distinct from (to_jsonb(old) - array['closed_on','updated_at'])
     and not private.can(new.project_id, 'rfi.edit') then
    raise exception 'You cannot edit RFIs' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger rfis_check_change before insert or update on public.rfis for each row execute function private.check_rfi_change();

drop policy "editors add rfi updates" on public.rfi_updates;
drop policy "authors edit own rfi updates" on public.rfi_updates;
drop policy "admins delete rfi updates" on public.rfi_updates;
create policy "update tick adds rfi updates" on public.rfi_updates for insert to authenticated with check (private.can(private.rfi_project(rfi_id), 'rfi.update'));
create policy "authors edit own rfi updates" on public.rfi_updates for update to authenticated
  using (created_by = (select auth.uid()) and private.can(private.rfi_project(rfi_id), 'rfi.update'))
  with check (created_by = (select auth.uid()) and private.can(private.rfi_project(rfi_id), 'rfi.update'));
create policy "delete tick deletes rfi updates" on public.rfi_updates for delete to authenticated using (private.can(private.rfi_project(rfi_id), 'rfi.delete'));

drop policy "authors add rfi files" on public.rfi_files;
drop policy "admins delete rfi files" on public.rfi_files;
create policy "authors add rfi files" on public.rfi_files for insert to authenticated
  with check (private.can(private.rfi_update_project(update_id), 'rfi.update') and private.rfi_update_author(update_id) = (select auth.uid())
    and private.path_project(storage_path) = private.rfi_update_project(update_id));
create policy "delete tick deletes rfi files" on public.rfi_files for delete to authenticated using (private.can(private.rfi_update_project(update_id), 'rfi.delete'));

-- 7. Stored files.
drop policy "editors upload konbase objects" on storage.objects;
drop policy "admins update konbase objects" on storage.objects;
drop policy "admins delete konbase objects" on storage.objects;
create policy "upload konbase objects" on storage.objects for insert to authenticated with check (
  case
    when bucket_id = 'drawings' then private.can(private.path_project(name), 'markups.drawings')
    when bucket_id = 'files' and split_part(name, '/', 2) = 'rfi' then private.can(private.path_project(name), 'rfi.update')
    when bucket_id in ('photos', 'files') then private.can(private.path_project(name), 'markups.add') or private.can(private.path_project(name), 'markups.others')
    else false
  end
);
create policy "delete tick overwrites konbase objects" on storage.objects for update to authenticated
  using (bucket_id in ('drawings', 'photos', 'files') and private.can(private.path_project(name),
    case when split_part(name, '/', 2) = 'rfi' then 'rfi.delete' else 'markups.delete' end))
  with check (bucket_id in ('drawings', 'photos', 'files') and private.can(private.path_project(name),
    case when split_part(name, '/', 2) = 'rfi' then 'rfi.delete' else 'markups.delete' end));
create policy "delete tick deletes konbase objects" on storage.objects for delete to authenticated
  using (bucket_id in ('drawings', 'photos', 'files') and private.can(private.path_project(name),
    case when split_part(name, '/', 2) = 'rfi' then 'rfi.delete' else 'markups.delete' end));

create or replace function public.drawing_files(p_markup_id uuid, p_mark_id uuid default null)
returns table(bucket text, name text) language sql stable set search_path = '' as $$
  select o.bucket_id::text, o.name
  from storage.objects o
  where private.can(private.markup_project(p_markup_id), 'markups.delete')
    and o.bucket_id in ('drawings', 'photos', 'files')
    and o.name like private.markup_project(p_markup_id)::text || '/' || p_markup_id::text || '/'
      || coalesce(p_mark_id::text || '/', '') || '%';
$$;

-- 8. The Team screen needs each person's ticks.
drop function public.company_people(uuid);
create function public.company_people(p_company_id uuid)
returns table(user_id uuid, email text, full_name text, role text, perms text[], is_me boolean, is_owner boolean, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.user_id, u.email::text, pr.full_name, c.role, c.perms, c.user_id = (select auth.uid()), c.user_id = co.owner_id, c.created_at
  from public.company_members c
  join auth.users u on u.id = c.user_id
  join public.companies co on co.id = c.company_id
  left join public.profiles pr on pr.user_id = c.user_id
  where c.company_id = p_company_id and private.is_company_member(p_company_id)
  order by (c.user_id = co.owner_id) desc, c.role, coalesce(pr.full_name, u.email::text);
$$;
revoke all on function public.company_people(uuid) from public, anon;
grant execute on function public.company_people(uuid) to authenticated;

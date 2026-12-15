-- Folders (16 Dec 2026): drawings are filed in a tree, usually Block > Level, shown on the side.
-- A folder can hold folders and drawings. A drawing's layers show under it in the tree.
-- Can mark adds folders (they also add drawings); only admins rename, move or delete them.

create table public.folders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  parent_id uuid references public.folders on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  sort_order int not null default 0,
  created_by uuid references auth.users default auth.uid(),
  created_at timestamptz not null default now()
);
create index folders_project_idx on public.folders (project_id);
create index folders_parent_idx on public.folders (parent_id);
-- No two folders with the same name side by side.
create unique index folders_name_unique on public.folders (project_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(trim(name)));

alter table public.markups add column folder_id uuid references public.folders on delete set null;
create index markups_folder_idx on public.markups (folder_id);

-- A folder's parent, and a drawing's folder, must be in the same project. A folder cannot sit inside itself.
create or replace function private.folder_check() returns trigger language plpgsql set search_path = '' as $$
declare
  v_project uuid;
  v_cursor uuid;
  v_depth int := 0;
begin
  if tg_table_name = 'folders' then
    if new.parent_id is null then return new; end if;
    select project_id into v_project from public.folders where id = new.parent_id;
    if v_project is distinct from new.project_id then
      raise exception 'The parent folder is in another project' using errcode = '23514';
    end if;
    v_cursor := new.parent_id;
    while v_cursor is not null loop
      if v_cursor = new.id then raise exception 'A folder cannot go inside itself' using errcode = '23514'; end if;
      v_depth := v_depth + 1;
      if v_depth > 20 then raise exception 'Folders go too deep' using errcode = '23514'; end if;
      select parent_id into v_cursor from public.folders where id = v_cursor;
    end loop;
  else
    if new.folder_id is null then return new; end if;
    select project_id into v_project from public.folders where id = new.folder_id;
    if v_project is distinct from new.project_id then
      raise exception 'The folder is in another project' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
create trigger folders_check before insert or update on public.folders for each row execute function private.folder_check();
create trigger markups_folder_check before insert or update of folder_id on public.markups for each row execute function private.folder_check();
create trigger folders_keep_parent before update on public.folders for each row execute function private.keep_parent('project_id');

alter table public.folders enable row level security;
create policy "members read folders" on public.folders for select to authenticated using (private.is_member(project_id));
create policy "editors add folders" on public.folders for insert to authenticated with check (private.can_edit(project_id));
create policy "admins update folders" on public.folders for update to authenticated
  using (private.is_owner(project_id)) with check (private.is_owner(project_id));
create policy "admins delete folders" on public.folders for delete to authenticated using (private.is_owner(project_id));

grant select, insert, update, delete on public.folders to authenticated;
revoke all on public.folders from anon;

-- Marks per layer, for the counts in the tree.
create view public.layer_progress with (security_invoker = true) as
select
  l.id as layer_id,
  l.markup_id,
  m.project_id,
  count(k.id) filter (where k.status = 'done') as done_count,
  count(k.id) as total_count
from public.layers l
join public.markups m on m.id = l.markup_id
left join public.marks k on k.layer_id = l.id
group by l.id, l.markup_id, m.project_id;
grant select on public.layer_progress to authenticated;
revoke all on public.layer_progress from anon;

-- One-off on 16 Dec 2026 (run by hand, not part of a fresh setup): existing drawings were filed by
-- their names, "A1 - LEVEL 7" into A1 > LEVEL 7; names without " - " into a folder of their own.


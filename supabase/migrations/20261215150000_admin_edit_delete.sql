-- Admins (company admins, and so the Owner) edit and delete drawings (15 Dec 2026).
-- Deleting was already admin-only. Renaming a drawing or a layer now is too, and admins can
-- point a drawing at a new revision's PDF inside the same project.

-- Drawings: only admins change them. The PDF may change (new revision), never the project.
drop policy if exists "editors update markups" on public.markups;
create policy "admins update markups" on public.markups for update to authenticated
  using (private.is_owner(project_id))
  with check (
    private.is_owner(project_id)
    and private.path_project(pdf_path) = project_id
    and (preview_path is null or private.path_project(preview_path) = project_id)
  );
drop trigger if exists markups_keep_parent on public.markups;
create trigger markups_keep_parent before update on public.markups
  for each row execute function private.keep_parent('project_id');

-- Layers: Can mark still adds them; only admins rename them.
drop policy if exists "editors update layers" on public.layers;
create policy "admins update layers" on public.layers for update to authenticated
  using (private.is_owner(private.markup_project(markup_id)))
  with check (private.is_owner(private.markup_project(markup_id)));

-- Stored files of a drawing (or one mark on it), so the app can remove them after a delete.
-- Admins only; runs with the caller's own rights, so storage rules still apply.
create or replace function public.drawing_files(p_markup_id uuid, p_mark_id uuid default null)
returns table (bucket text, name text)
language sql stable security invoker set search_path = '' as $$
  select o.bucket_id::text, o.name
  from storage.objects o
  where private.is_owner(private.markup_project(p_markup_id))
    and o.bucket_id in ('drawings', 'photos', 'files')
    and o.name like private.markup_project(p_markup_id)::text || '/' || p_markup_id::text || '/'
      || coalesce(p_mark_id::text || '/', '') || '%';
$$;
revoke all on function public.drawing_files(uuid, uuid) from public, anon;
grant execute on function public.drawing_files(uuid, uuid) to authenticated;

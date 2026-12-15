-- Only admins (project owners) add folders, like renaming, moving and deleting them.
drop policy if exists "editors add folders" on public.folders;
create policy "admins add folders" on public.folders for insert to authenticated with check (private.is_owner(project_id));

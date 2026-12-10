-- Only admins (owners) can delete drawings, layers, marks, photos and files.
drop policy "editors delete layers" on public.layers;
create policy "admins delete layers" on public.layers for delete to authenticated
  using (private.is_owner(private.markup_project(markup_id)));

drop policy "editors delete files" on public.mark_files;
create policy "admins delete files" on public.mark_files for delete to authenticated
  using (private.is_owner(private.mark_project(mark_id)));

drop policy "editors delete photos" on public.mark_photos;
create policy "admins delete photos" on public.mark_photos for delete to authenticated
  using (private.is_owner(private.mark_project(mark_id)));

drop policy "editors delete marks" on public.marks;
create policy "admins delete marks" on public.marks for delete to authenticated
  using (private.is_owner(private.layer_project(layer_id)));

drop policy "editors delete markups" on public.markups;
create policy "admins delete markups" on public.markups for delete to authenticated
  using (private.is_owner(project_id));

drop policy "editors delete konbase objects" on storage.objects;
create policy "admins delete konbase objects" on storage.objects for delete to authenticated
  using (bucket_id in ('drawings', 'photos', 'files') and private.is_owner(private.path_project(name)));

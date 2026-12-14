-- The last project each person opened, so every device opens back where they left off.
create table public.user_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  last_project_id uuid references public.projects(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.user_prefs enable row level security;
create policy "own prefs read" on public.user_prefs for select to authenticated using (user_id = (select auth.uid()));
create policy "own prefs insert" on public.user_prefs for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own prefs update" on public.user_prefs for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create index user_prefs_last_project_idx on public.user_prefs (last_project_id);

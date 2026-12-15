-- Each person's full name, typed by them once on first sign-in. Teammates see it via company_people.
create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  full_name text not null check (char_length(btrim(full_name)) between 2 and 80),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
create policy "own profile read" on public.profiles for select to authenticated using (user_id = (select auth.uid()));
create policy "own profile insert" on public.profiles for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own profile update" on public.profiles for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.profiles from anon;
revoke truncate, references, trigger on public.profiles from authenticated;

drop function public.company_people(uuid);
create function public.company_people(p_company_id uuid)
returns table (user_id uuid, email text, full_name text, role text, is_me boolean, is_owner boolean, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.user_id, u.email::text, pr.full_name, c.role, c.user_id = (select auth.uid()), c.user_id = co.owner_id, c.created_at
  from public.company_members c
  join auth.users u on u.id = c.user_id
  join public.companies co on co.id = c.company_id
  left join public.profiles pr on pr.user_id = c.user_id
  where c.company_id = p_company_id and private.is_company_member(p_company_id)
  order by (c.user_id = co.owner_id) desc, c.role, coalesce(pr.full_name, u.email::text);
$$;
revoke all on function public.company_people(uuid) from public, anon;
grant execute on function public.company_people(uuid) to authenticated;

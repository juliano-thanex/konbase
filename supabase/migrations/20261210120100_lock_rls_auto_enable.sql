-- Supabase's built-in RLS auto-enable event trigger function (present on some projects)
-- should not be callable over the API.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;

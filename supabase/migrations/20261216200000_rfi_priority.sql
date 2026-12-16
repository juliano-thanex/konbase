-- RFI priority (16 Dec 2026): High, Medium or Low, optional. Juliano's Excel register has it as "Category".
alter table public.rfis add column priority text check (priority in ('high', 'medium', 'low'));

-- The list view picks the new column up (rebuilt, as the column sits before the view's own ones).
drop view public.rfi_list;
create view public.rfi_list with (security_invoker = true) as
select
  r.*,
  coalesce(c.update_count, 0) as update_count,
  l.body as latest_body,
  l.created_at as latest_at
from public.rfis r
left join lateral (select count(*)::int as update_count from public.rfi_updates u where u.rfi_id = r.id) c on true
left join lateral (
  select u.body, u.created_at from public.rfi_updates u where u.rfi_id = r.id order by u.number desc limit 1
) l on true;
revoke all on public.rfi_list from anon, authenticated;
grant select on public.rfi_list to authenticated;

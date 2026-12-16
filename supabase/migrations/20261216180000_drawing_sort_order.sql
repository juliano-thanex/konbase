-- Drawing order (16 Dec 2026, BUG-003): admins move drawings up and down in a folder's Manage window,
-- and the side menu shows that order for everyone. Layers already have sort_order.
--
-- Every drawing starts at 0, and drawings with the same number keep sorting by reference, so nothing
-- moves until someone reorders a folder. Updating it uses the existing "admins update markups" rule.

alter table public.markups add column sort_order int not null default 0;

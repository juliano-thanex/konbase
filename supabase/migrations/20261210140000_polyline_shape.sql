-- Polyline: a line through several points, tapped one by one.
alter table public.marks drop constraint marks_shape_type_check;
alter table public.marks add constraint marks_shape_type_check
  check (shape_type in ('box', 'square', 'circle', 'shape', 'line', 'polyline', 'arrow', 'pen', 'text'));

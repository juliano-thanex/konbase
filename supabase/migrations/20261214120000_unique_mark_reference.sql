-- A reference is unique within a layer of one drawing: Column 3 can exist on Level 1 and Level 2, not twice on one drawing.
create unique index marks_reference_unique on public.marks (layer_id, lower(btrim(name)));

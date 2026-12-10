-- 20260902151457 added length caps that the original column checks already
-- covered more tightly (e.g. title 1–160 trimmed vs a looser <= 200).
-- recipes_notes_length stays: it is the only cap on notes.
alter table public.recipes
  drop constraint if exists recipes_title_length,
  drop constraint if exists recipes_source_url_length;
alter table public.ingredients drop constraint if exists ingredients_name_length;
alter table public.recipe_ingredients drop constraint if exists recipe_ingredients_item_length;
alter table public.tags drop constraint if exists tags_name_length;
alter table public.households drop constraint if exists households_name_length;
alter table public.household_members drop constraint if exists household_members_display_name_length;

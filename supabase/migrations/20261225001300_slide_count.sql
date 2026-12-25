-- How many slides a deck has, without sending the whole deck to the projects list.
create or replace function public.slide_count(public.decks) returns int language sql stable as $$
  select coalesce(jsonb_array_length($1.spec->'slides'), 0) $$;

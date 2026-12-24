-- The chat beside the slides: one conversation per deck, shared by everyone who can open the deck.
-- messages is what the model sees (with tool calls); display is what people see.
create table public.deck_chats (
  deck_id uuid primary key references public.decks on delete cascade,
  messages jsonb not null default '[]',
  display jsonb not null default '[]',
  busy_until timestamptz,
  updated_by uuid references auth.users,
  updated_at timestamptz default now()
);
alter table public.deck_chats enable row level security;
create policy "see" on public.deck_chats for select using (can_see_project(deck_project(deck_id)));
create policy "edit" on public.deck_chats for all using (can_edit_project(deck_project(deck_id))) with check (can_edit_project(deck_project(deck_id)));

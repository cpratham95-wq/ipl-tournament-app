-- Run in Supabase SQL Editor (after initial schema)

alter table cricket_batting
  add column if not exists fielder_player_id uuid references players(id);

create table if not exists cricket_events (
  id uuid primary key default gen_random_uuid(),
  innings_id uuid not null references cricket_innings(id) on delete cascade,
  created_at timestamptz default now(),
  event_type text not null,
  payload jsonb not null
);

create index if not exists cricket_events_innings_created
  on cricket_events (innings_id, created_at desc);

alter table cricket_events enable row level security;
drop policy if exists "public read cricket_events" on cricket_events;
drop policy if exists "public insert cricket_events" on cricket_events;
drop policy if exists "public delete cricket_events" on cricket_events;
create policy "public read cricket_events" on cricket_events for select using (true);
create policy "public insert cricket_events" on cricket_events for insert with check (true);
create policy "public delete cricket_events" on cricket_events for delete using (true);

grant all on table cricket_events to anon, authenticated;
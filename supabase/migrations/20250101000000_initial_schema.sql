-- Safe to run more than once (fixes "type already exists" errors)
-- Supabase → SQL Editor → paste all → Run

create extension if not exists "uuid-ossp";

do $$ begin
  create type sport_type as enum ('cricket', 'football');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type match_status as enum ('scheduled', 'live', 'completed');
exception when duplicate_object then null;
end $$;

create table if not exists seasons (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz default now()
);

create table if not exists teams (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id) on delete cascade,
  name text not null,
  unique (season_id, name)
);

create table if not exists players (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams(id) on delete cascade,
  name text not null
);

create table if not exists matches (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons(id) on delete cascade,
  week_number int not null,
  sport sport_type not null,
  team_a_id uuid not null references teams(id),
  team_b_id uuid not null references teams(id),
  status match_status not null default 'scheduled',
  team_a_overs decimal(4,1),
  team_b_overs decimal(4,1),
  winner_team_id uuid references teams(id),
  notes text,
  created_at timestamptz default now(),
  check (team_a_id <> team_b_id)
);

create table if not exists match_squads (
  match_id uuid not null references matches(id) on delete cascade,
  player_id uuid not null references players(id) on delete cascade,
  primary key (match_id, player_id)
);

create table if not exists cricket_innings (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id) on delete cascade,
  innings_number int not null check (innings_number in (1, 2)),
  batting_team_id uuid not null references teams(id),
  total_runs int not null default 0,
  total_wickets int not null default 0,
  total_overs decimal(4,1) not null default 0,
  extras int not null default 0,
  unique (match_id, innings_number)
);

create table if not exists cricket_batting (
  id uuid primary key default gen_random_uuid(),
  innings_id uuid not null references cricket_innings(id) on delete cascade,
  player_id uuid not null references players(id),
  runs int not null default 0,
  balls int not null default 0,
  fours int not null default 0,
  sixes int not null default 0,
  dismissal text,
  bowler_player_id uuid references players(id),
  batting_order int not null default 0,
  unique (innings_id, player_id)
);

create table if not exists cricket_bowling (
  id uuid primary key default gen_random_uuid(),
  innings_id uuid not null references cricket_innings(id) on delete cascade,
  player_id uuid not null references players(id),
  overs decimal(4,1) not null default 0,
  maidens int not null default 0,
  runs_conceded int not null default 0,
  wickets int not null default 0,
  unique (innings_id, player_id)
);

create table if not exists football_goals (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id) on delete cascade,
  team_id uuid not null references teams(id),
  scorer_player_id uuid not null references players(id),
  assist_player_id uuid references players(id),
  minute int,
  created_at timestamptz default now()
);

-- Realtime (ignore if already added)
do $$ begin alter publication supabase_realtime add table matches; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table cricket_innings; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table cricket_batting; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table cricket_bowling; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table football_goals; exception when others then null; end $$;

alter table seasons enable row level security;
alter table teams enable row level security;
alter table players enable row level security;
alter table matches enable row level security;
alter table match_squads enable row level security;
alter table cricket_innings enable row level security;
alter table cricket_batting enable row level security;
alter table cricket_bowling enable row level security;
alter table football_goals enable row level security;

drop policy if exists "public read seasons" on seasons;
drop policy if exists "public insert seasons" on seasons;
drop policy if exists "public update seasons" on seasons;
create policy "public read seasons" on seasons for select using (true);
create policy "public insert seasons" on seasons for insert with check (true);
create policy "public update seasons" on seasons for update using (true);

drop policy if exists "public read teams" on teams;
drop policy if exists "public insert teams" on teams;
drop policy if exists "public update teams" on teams;
drop policy if exists "public delete teams" on teams;
create policy "public read teams" on teams for select using (true);
create policy "public insert teams" on teams for insert with check (true);
create policy "public update teams" on teams for update using (true);
create policy "public delete teams" on teams for delete using (true);

drop policy if exists "public read players" on players;
drop policy if exists "public insert players" on players;
drop policy if exists "public update players" on players;
drop policy if exists "public delete players" on players;
create policy "public read players" on players for select using (true);
create policy "public insert players" on players for insert with check (true);
create policy "public update players" on players for update using (true);
create policy "public delete players" on players for delete using (true);

drop policy if exists "public read matches" on matches;
drop policy if exists "public insert matches" on matches;
drop policy if exists "public update matches" on matches;
drop policy if exists "public delete matches" on matches;
create policy "public read matches" on matches for select using (true);
create policy "public insert matches" on matches for insert with check (true);
create policy "public update matches" on matches for update using (true);
create policy "public delete matches" on matches for delete using (true);

drop policy if exists "public read match_squads" on match_squads;
drop policy if exists "public insert match_squads" on match_squads;
drop policy if exists "public delete match_squads" on match_squads;
create policy "public read match_squads" on match_squads for select using (true);
create policy "public insert match_squads" on match_squads for insert with check (true);
create policy "public delete match_squads" on match_squads for delete using (true);

drop policy if exists "public read cricket_innings" on cricket_innings;
drop policy if exists "public insert cricket_innings" on cricket_innings;
drop policy if exists "public update cricket_innings" on cricket_innings;
create policy "public read cricket_innings" on cricket_innings for select using (true);
create policy "public insert cricket_innings" on cricket_innings for insert with check (true);
create policy "public update cricket_innings" on cricket_innings for update using (true);

drop policy if exists "public read cricket_batting" on cricket_batting;
drop policy if exists "public insert cricket_batting" on cricket_batting;
drop policy if exists "public update cricket_batting" on cricket_batting;
create policy "public read cricket_batting" on cricket_batting for select using (true);
create policy "public insert cricket_batting" on cricket_batting for insert with check (true);
create policy "public update cricket_batting" on cricket_batting for update using (true);

drop policy if exists "public read cricket_bowling" on cricket_bowling;
drop policy if exists "public insert cricket_bowling" on cricket_bowling;
drop policy if exists "public update cricket_bowling" on cricket_bowling;
create policy "public read cricket_bowling" on cricket_bowling for select using (true);
create policy "public insert cricket_bowling" on cricket_bowling for insert with check (true);
create policy "public update cricket_bowling" on cricket_bowling for update using (true);

drop policy if exists "public read football_goals" on football_goals;
drop policy if exists "public insert football_goals" on football_goals;
drop policy if exists "public delete football_goals" on football_goals;
create policy "public read football_goals" on football_goals for select using (true);
create policy "public insert football_goals" on football_goals for insert with check (true);
create policy "public delete football_goals" on football_goals for delete using (true);

-- API role can read/write (required for browser app)
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;
grant all on all sequences in schema public to anon, authenticated;
grant usage on type sport_type to anon, authenticated;
grant usage on type match_status to anon, authenticated;
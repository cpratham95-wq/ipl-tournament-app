-- Cricket scoring as database functions: one request per ball instead of ~11.
-- Each function locks the innings row, snapshots it for Undo, applies atomic
-- increments, logs the event, and returns the match scorecard so the client
-- does not need to refetch.
--
-- Also stores the scorer's live state (batters, bowler, ball in over) on the
-- innings, so scoring can resume from any device, and marks innings completed.
--
-- Cloud: run this whole file once in Supabase -> SQL Editor (after schema + cricket v2).
-- Safe to re-run.

-- ── schema ─────────────────────────────────────────────────────────────────

alter table cricket_innings add column if not exists live_state jsonb;
alter table cricket_innings add column if not exists completed boolean not null default false;
alter table cricket_innings add column if not exists wides int not null default 0;
alter table cricket_innings add column if not exists no_balls int not null default 0;

-- Match settings and result
alter table matches add column if not exists overs_limit int check (overs_limit > 0);
alter table matches add column if not exists overs_per_bowler int not null default 1 check (overs_per_bowler > 0);
alter table matches add column if not exists result_text text;
alter table matches add column if not exists tie_resolution text check (tie_resolution in ('super_over', 'shared'));

-- Innings 3 and 4 are the super over
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'cricket_innings'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%innings_number%'
  loop
    execute format('alter table cricket_innings drop constraint %I', c);
  end loop;
end $$;
alter table cricket_innings add constraint cricket_innings_innings_number_check
  check (innings_number between 1 and 4);

-- Backfill: innings of finished matches, and any innings followed by a later one, are done.
update cricket_innings i set completed = true
where not i.completed and (
  exists (select 1 from matches m where m.id = i.match_id and m.status = 'completed')
  or exists (select 1 from cricket_innings j where j.match_id = i.match_id and j.innings_number > i.innings_number)
);

-- Earlier versions of these functions had different parameters.
drop function if exists cricket_score_legal_runs(uuid, uuid, int, uuid, int, jsonb);
drop function if exists cricket_score_wide(uuid, uuid, int, jsonb);
drop function if exists cricket_score_no_ball(uuid, uuid, int, uuid, int, jsonb);
drop function if exists cricket_score_dismissal(uuid, uuid, int, uuid, uuid, text, uuid, int, boolean, boolean, text, jsonb);
drop function if exists cricket_score_retire_hurt(uuid, uuid, int, jsonb);
drop function if exists cricket_score_legal_runs(uuid, uuid, int, uuid, int, jsonb, jsonb);
drop function if exists cricket_score_dismissal(uuid, uuid, int, uuid, uuid, text, uuid, int, boolean, boolean, text, jsonb, jsonb, boolean);

-- ── helpers (not callable through the API) ─────────────────────────────────

create or replace function _cricket_add_ball(o numeric)
returns numeric language sql immutable as $$
  -- 3.5 -> 4.0, 3.2 -> 3.3 (decimal overs: whole overs + balls/10)
  select (floor(b / 6) + (b % 6) / 10.0)::numeric(4,1)
  from (select (floor(o) * 6 + round((o - floor(o)) * 10) + 1)::int as b) x;
$$;

create or replace function _cricket_snap(p_innings_id uuid)
returns jsonb language sql stable as $$
  -- Same shape the app used for Undo: { batting: {player_id: row}, bowling: {...}, innings: {...} }
  select jsonb_build_object(
    'batting', coalesce((select jsonb_object_agg(b.player_id, to_jsonb(b))
                         from cricket_batting b where b.innings_id = p_innings_id), '{}'::jsonb),
    'bowling', coalesce((select jsonb_object_agg(w.player_id, to_jsonb(w))
                         from cricket_bowling w where w.innings_id = p_innings_id), '{}'::jsonb),
    'innings', (select jsonb_build_object('total_runs', i.total_runs, 'total_wickets', i.total_wickets,
                                          'total_overs', i.total_overs, 'extras', i.extras,
                                          'wides', i.wides, 'no_balls', i.no_balls)
                from cricket_innings i where i.id = p_innings_id)
  );
$$;

create or replace function _cricket_match_state(p_match_id uuid)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'innings', coalesce((select jsonb_agg(to_jsonb(i) order by i.innings_number)
                         from cricket_innings i where i.match_id = p_match_id), '[]'::jsonb),
    'batting', coalesce((select jsonb_agg(to_jsonb(b))
                         from cricket_batting b join cricket_innings i on i.id = b.innings_id
                         where i.match_id = p_match_id), '[]'::jsonb),
    'bowling', coalesce((select jsonb_agg(to_jsonb(w))
                         from cricket_bowling w join cricket_innings i on i.id = w.innings_id
                         where i.match_id = p_match_id), '[]'::jsonb)
  );
$$;

-- Locks the innings row (serialises concurrent scorers) and returns its match id.
create or replace function _cricket_lock_innings(p_innings_id uuid)
returns uuid language plpgsql as $$
declare v_match uuid; v_done boolean;
begin
  select match_id, completed into v_match, v_done from cricket_innings where id = p_innings_id for update;
  if v_match is null then
    raise exception 'Innings % not found', p_innings_id;
  end if;
  if v_done then
    raise exception 'Innings has ended. Reopen it to keep scoring.';
  end if;
  return v_match;
end $$;

-- Refuses a ball scored from an out-of-date screen: the batters/bowler the
-- client thinks are in must match the saved live state.
create or replace function _cricket_check_live(p_innings_id uuid, p_live_before jsonb)
returns void language plpgsql as $$
declare v_saved jsonb;
begin
  select live_state into v_saved from cricket_innings where id = p_innings_id;
  if v_saved is null or p_live_before is null then return; end if;
  if coalesce(v_saved ->> 'striker', '') <> coalesce(p_live_before ->> 'striker', '')
     or coalesce(v_saved ->> 'nonStriker', '') <> coalesce(p_live_before ->> 'nonStriker', '')
     or coalesce(v_saved ->> 'bowler', '') <> coalesce(p_live_before ->> 'bowler', '') then
    raise exception 'STALE_SCORER: the score changed on another screen. It has been refreshed; check and tap again.';
  end if;
end $$;

create or replace function _cricket_ensure_batting(p_innings_id uuid, p_player_id uuid, p_order int)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into cricket_batting (innings_id, player_id, batting_order)
  values (p_innings_id, p_player_id, p_order)
  on conflict (innings_id, player_id) do nothing;
  select id into v_id from cricket_batting where innings_id = p_innings_id and player_id = p_player_id;
  return v_id;
end $$;

create or replace function _cricket_ensure_bowling(p_innings_id uuid, p_player_id uuid)
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into cricket_bowling (innings_id, player_id)
  values (p_innings_id, p_player_id)
  on conflict (innings_id, player_id) do nothing;
  select id into v_id from cricket_bowling where innings_id = p_innings_id and player_id = p_player_id;
  return v_id;
end $$;

create or replace function _cricket_log_event(p_innings_id uuid, p_type text, p_payload jsonb)
returns void language sql as $$
  insert into cricket_events (innings_id, event_type, payload) values (p_innings_id, p_type, p_payload);
$$;

-- ── scoring API ────────────────────────────────────────────────────────────

create or replace function cricket_score_legal_runs(
  p_innings_id uuid, p_striker_id uuid, p_striker_order int, p_bowler_id uuid,
  p_runs int, p_live_before jsonb, p_live_after jsonb, p_maiden boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_match uuid; v_snap jsonb; v_bat uuid; v_bowl uuid;
begin
  v_match := _cricket_lock_innings(p_innings_id);
  perform _cricket_check_live(p_innings_id, p_live_before);
  v_snap := _cricket_snap(p_innings_id);
  v_bat := _cricket_ensure_batting(p_innings_id, p_striker_id, p_striker_order);
  v_bowl := _cricket_ensure_bowling(p_innings_id, p_bowler_id);

  update cricket_batting set
    runs = runs + p_runs, balls = balls + 1,
    fours = fours + (p_runs = 4)::int, sixes = sixes + (p_runs = 6)::int
  where id = v_bat;
  update cricket_bowling set
    runs_conceded = runs_conceded + p_runs, overs = _cricket_add_ball(overs),
    maidens = maidens + p_maiden::int  -- client sets it when this ball ends a 0-run over
  where id = v_bowl;
  update cricket_innings set
    total_runs = total_runs + p_runs, total_overs = _cricket_add_ball(total_overs),
    live_state = p_live_after
  where id = p_innings_id;

  perform _cricket_log_event(p_innings_id, 'legal_runs',
    jsonb_build_object('liveBefore', p_live_before, 'snapBefore', v_snap, 'runs', p_runs));
  return _cricket_match_state(v_match);
end $$;

create or replace function cricket_score_wide(
  p_innings_id uuid, p_bowler_id uuid, p_wide_runs int, p_live_before jsonb, p_live_after jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_match uuid; v_snap jsonb; v_bowl uuid;
begin
  v_match := _cricket_lock_innings(p_innings_id);
  perform _cricket_check_live(p_innings_id, p_live_before);
  v_snap := _cricket_snap(p_innings_id);
  v_bowl := _cricket_ensure_bowling(p_innings_id, p_bowler_id);

  update cricket_bowling set runs_conceded = runs_conceded + p_wide_runs where id = v_bowl;
  update cricket_innings set
    total_runs = total_runs + p_wide_runs, extras = extras + p_wide_runs,
    wides = wides + p_wide_runs,
    live_state = p_live_after
  where id = p_innings_id;

  perform _cricket_log_event(p_innings_id, 'wide',
    jsonb_build_object('liveBefore', p_live_before, 'snapBefore', v_snap, 'wideRuns', p_wide_runs));
  return _cricket_match_state(v_match);
end $$;

create or replace function cricket_score_no_ball(
  p_innings_id uuid, p_striker_id uuid, p_striker_order int, p_bowler_id uuid,
  p_bat_runs int, p_live_before jsonb, p_live_after jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_match uuid; v_snap jsonb; v_bat uuid; v_bowl uuid;
begin
  v_match := _cricket_lock_innings(p_innings_id);
  perform _cricket_check_live(p_innings_id, p_live_before);
  v_snap := _cricket_snap(p_innings_id);
  v_bat := _cricket_ensure_batting(p_innings_id, p_striker_id, p_striker_order);
  v_bowl := _cricket_ensure_bowling(p_innings_id, p_bowler_id);

  -- 1-run penalty to extras; runs off the bat go to the batter.
  -- A no ball counts as a ball faced by the striker (a wide doesn't).
  update cricket_batting set
    runs = runs + p_bat_runs, balls = balls + 1,
    fours = fours + (p_bat_runs = 4)::int, sixes = sixes + (p_bat_runs = 6)::int
  where id = v_bat;
  update cricket_bowling set runs_conceded = runs_conceded + 1 + p_bat_runs where id = v_bowl;
  update cricket_innings set
    total_runs = total_runs + 1 + p_bat_runs, extras = extras + 1,
    no_balls = no_balls + 1,
    live_state = p_live_after
  where id = p_innings_id;

  perform _cricket_log_event(p_innings_id, 'no_ball_runs',
    jsonb_build_object('liveBefore', p_live_before, 'snapBefore', v_snap, 'batRuns', p_bat_runs));
  return _cricket_match_state(v_match);
end $$;

create or replace function cricket_score_dismissal(
  p_innings_id uuid, p_striker_id uuid, p_striker_order int, p_bowler_id uuid,
  p_out_id uuid, p_kind text, p_fielder_id uuid, p_runs_before_out int,
  p_legal_ball boolean, p_credit_bowler boolean, p_dismissal_label text,
  p_live_before jsonb, p_live_after jsonb, p_no_ball boolean default false,
  p_maiden boolean default false
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_match uuid; v_snap jsonb; v_bat uuid; v_out uuid; v_bowl uuid; v_pen int;
begin
  v_match := _cricket_lock_innings(p_innings_id);
  perform _cricket_check_live(p_innings_id, p_live_before);
  v_snap := _cricket_snap(p_innings_id);
  v_pen := p_no_ball::int;  -- run out off a no ball: 1-run penalty to extras and bowler

  -- the striker faced the ball (even when the non-striker is the one run out);
  -- a no ball counts as a ball faced. Retirements happen between balls.
  v_bat := _cricket_ensure_batting(p_innings_id, p_striker_id, p_striker_order);
  update cricket_batting set
    runs = runs + p_runs_before_out,
    balls = balls + (p_legal_ball or p_no_ball)::int
  where id = v_bat;

  v_out := _cricket_ensure_batting(p_innings_id, p_out_id, p_striker_order);
  v_bowl := _cricket_ensure_bowling(p_innings_id, p_bowler_id);

  update cricket_batting set
    dismissal = p_dismissal_label,
    bowler_player_id = case when p_credit_bowler then p_bowler_id end,
    fielder_player_id = coalesce(p_fielder_id, fielder_player_id)
  where id = v_out;
  update cricket_bowling set
    runs_conceded = runs_conceded + p_runs_before_out + v_pen,
    overs = case when p_legal_ball then _cricket_add_ball(overs) else overs end,
    wickets = wickets + p_credit_bowler::int,
    maidens = maidens + p_maiden::int
  where id = v_bowl;
  update cricket_innings set
    total_runs = total_runs + p_runs_before_out + v_pen,
    extras = extras + v_pen,
    no_balls = no_balls + v_pen,
    total_overs = case when p_legal_ball then _cricket_add_ball(total_overs) else total_overs end,
    total_wickets = total_wickets + (p_kind <> 'retired_hurt')::int,
    live_state = p_live_after
  where id = p_innings_id;

  perform _cricket_log_event(p_innings_id, 'dismissal',
    jsonb_build_object('liveBefore', p_live_before, 'snapBefore', v_snap, 'kind', p_kind, 'noBall', p_no_ball));
  return _cricket_match_state(v_match);
end $$;

create or replace function cricket_score_retire_hurt(
  p_innings_id uuid, p_out_id uuid, p_striker_order int, p_live_before jsonb, p_live_after jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_match uuid; v_snap jsonb; v_out uuid;
begin
  v_match := _cricket_lock_innings(p_innings_id);
  perform _cricket_check_live(p_innings_id, p_live_before);
  v_snap := _cricket_snap(p_innings_id);
  v_out := _cricket_ensure_batting(p_innings_id, p_out_id, p_striker_order);
  update cricket_batting set dismissal = 'retired hurt' where id = v_out;
  update cricket_innings set live_state = p_live_after where id = p_innings_id;
  perform _cricket_log_event(p_innings_id, 'retire_hurt',
    jsonb_build_object('liveBefore', p_live_before, 'snapBefore', v_snap));
  return _cricket_match_state(v_match);
end $$;

-- Reverts the latest event of an innings (works for events logged by the old
-- client code too: same payload shape). Returns { live_before, state }.
create or replace function cricket_undo_last(p_innings_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_match uuid; v_ev cricket_events; v_snap jsonb;
begin
  v_match := _cricket_lock_innings(p_innings_id);
  select * into v_ev from cricket_events
  where innings_id = p_innings_id order by created_at desc limit 1;
  if v_ev.id is null then
    return jsonb_build_object('live_before', null, 'state', _cricket_match_state(v_match));
  end if;
  v_snap := v_ev.payload -> 'snapBefore';

  update cricket_innings set
    total_runs = (v_snap -> 'innings' ->> 'total_runs')::int,
    total_wickets = (v_snap -> 'innings' ->> 'total_wickets')::int,
    total_overs = (v_snap -> 'innings' ->> 'total_overs')::numeric,
    extras = (v_snap -> 'innings' ->> 'extras')::int,
    wides = coalesce((v_snap -> 'innings' ->> 'wides')::int, wides),
    no_balls = coalesce((v_snap -> 'innings' ->> 'no_balls')::int, no_balls),
    live_state = coalesce(v_ev.payload -> 'liveBefore', live_state)
  where id = p_innings_id;

  -- rows created by the undone event
  delete from cricket_batting b where b.innings_id = p_innings_id
    and not exists (select 1 from jsonb_each(v_snap -> 'batting') e where (e.value ->> 'id')::uuid = b.id);
  delete from cricket_bowling w where w.innings_id = p_innings_id
    and not exists (select 1 from jsonb_each(v_snap -> 'bowling') e where (e.value ->> 'id')::uuid = w.id);

  update cricket_batting t set
    runs = s.runs, balls = s.balls, fours = s.fours, sixes = s.sixes,
    dismissal = s.dismissal, bowler_player_id = s.bowler_player_id,
    fielder_player_id = case when e.value ? 'fielder_player_id' then s.fielder_player_id else t.fielder_player_id end,
    batting_order = s.batting_order
  from jsonb_each(v_snap -> 'batting') e, jsonb_populate_record(null::cricket_batting, e.value) s
  where t.id = s.id;

  update cricket_bowling t set
    overs = s.overs, maidens = s.maidens, runs_conceded = s.runs_conceded, wickets = s.wickets
  from jsonb_each(v_snap -> 'bowling') e, jsonb_populate_record(null::cricket_bowling, e.value) s
  where t.id = s.id;

  delete from cricket_events where id = v_ev.id;
  return jsonb_build_object('live_before', v_ev.payload -> 'liveBefore', 'state', _cricket_match_state(v_match));
end $$;

-- ── privileges ─────────────────────────────────────────────────────────────

revoke execute on function
  _cricket_add_ball(numeric), _cricket_snap(uuid), _cricket_match_state(uuid),
  _cricket_lock_innings(uuid), _cricket_ensure_batting(uuid, uuid, int),
  _cricket_ensure_bowling(uuid, uuid), _cricket_log_event(uuid, text, jsonb),
  _cricket_check_live(uuid, jsonb)
from public, anon, authenticated;

grant execute on function
  cricket_score_legal_runs(uuid, uuid, int, uuid, int, jsonb, jsonb, boolean),
  cricket_score_wide(uuid, uuid, int, jsonb, jsonb),
  cricket_score_no_ball(uuid, uuid, int, uuid, int, jsonb, jsonb),
  cricket_score_dismissal(uuid, uuid, int, uuid, uuid, text, uuid, int, boolean, boolean, text, jsonb, jsonb, boolean, boolean),
  cricket_score_retire_hurt(uuid, uuid, int, jsonb, jsonb),
  cricket_undo_last(uuid)
to anon, authenticated;

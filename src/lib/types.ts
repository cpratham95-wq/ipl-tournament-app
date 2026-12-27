import type { CricketLiveState } from "./cricket-live";

export type Sport = "cricket" | "football";
export type MatchStatus = "scheduled" | "live" | "completed";

export type Season = {
  id: string;
  name: string;
  created_at?: string;
};

export type Team = {
  id: string;
  season_id: string;
  name: string;
};

export type Player = {
  id: string;
  team_id: string;
  name: string;
};

export type Match = {
  id: string;
  season_id: string;
  week_number: number;
  sport: Sport;
  team_a_id: string;
  team_b_id: string;
  status: MatchStatus;
  team_a_overs?: number | null;
  team_b_overs?: number | null;
  winner_team_id?: string | null;
  notes?: string | null;
  /** Overs per innings (null = no limit). Editable until innings 2 starts. */
  overs_limit?: number | null;
  overs_per_bowler?: number;
  /** e.g. "Tigers won by 12 runs" */
  result_text?: string | null;
  tie_resolution?: "super_over" | "shared" | null;
  created_at?: string;
};

export type CricketInnings = {
  id: string;
  match_id: string;
  innings_number: 1 | 2 | 3 | 4;
  batting_team_id: string;
  total_runs: number;
  total_wickets: number;
  total_overs: number;
  extras: number;
  wides: number;
  no_balls: number;
  /** Scorer's live state (batters, bowler, ball in over); null before it's set. */
  live_state: CricketLiveState | null;
  completed: boolean;
};

export type CricketBatting = {
  id: string;
  innings_id: string;
  player_id: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dismissal: string | null;
  bowler_player_id: string | null;
  fielder_player_id?: string | null;
  batting_order: number;
};

export type CricketBowling = {
  id: string;
  innings_id: string;
  player_id: string;
  overs: number;
  maidens: number;
  runs_conceded: number;
  wickets: number;
};

export type FootballGoal = {
  id: string;
  match_id: string;
  team_id: string;
  scorer_player_id: string;
  assist_player_id: string | null;
  minute: number | null;
  created_at?: string;
};

export type TeamStanding = {
  team_id: string;
  team_name: string;
  played: number;
  won: number;
  lost: number;
  points: number;
  goals_for?: number;
  goals_against?: number;
};
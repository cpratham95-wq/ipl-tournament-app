import type {
  CricketBatting,
  CricketBowling,
  FootballGoal,
  Match,
  Player,
  Team,
} from "./types";

export type PlayerCricketBat = {
  match_id: string;
  week: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dismissal: string | null;
};

export type PlayerCricketBowl = {
  match_id: string;
  week: number;
  overs: number;
  runs: number;
  wickets: number;
};

export type PlayerFootball = {
  match_id: string;
  week: number;
  goals: number;
  assists: number;
};

export type PlayerStats = {
  player: Player;
  team: Team;
  cricketBat: PlayerCricketBat[];
  cricketBowl: PlayerCricketBowl[];
  football: PlayerFootball[];
  totals: {
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    wickets: number;
    bowlRuns: number;
    goals: number;
    assists: number;
  };
};

export function buildPlayerStats(
  player: Player,
  team: Team,
  matches: Match[],
  inningsByMatch: Map<string, { id: string }[]>,
  batting: CricketBatting[],
  bowling: CricketBowling[],
  goals: FootballGoal[]
): PlayerStats {
  const matchWeek = Object.fromEntries(matches.map((m) => [m.id, m.week_number]));
  const innToMatch = new Map<string, string>();
  for (const [mid, inns] of inningsByMatch) {
    for (const i of inns) innToMatch.set(i.id, mid);
  }

  const cricketBat: PlayerCricketBat[] = batting
    .filter((b) => b.player_id === player.id)
    .map((b) => {
      const mid = innToMatch.get(b.innings_id) ?? "";
      return {
        match_id: mid,
        week: matchWeek[mid] ?? 0,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        dismissal: b.dismissal,
      };
    });

  const cricketBowl: PlayerCricketBowl[] = bowling
    .filter((b) => b.player_id === player.id)
    .map((b) => {
      const mid = innToMatch.get(b.innings_id) ?? "";
      return {
        match_id: mid,
        week: matchWeek[mid] ?? 0,
        overs: b.overs,
        runs: b.runs_conceded,
        wickets: b.wickets,
      };
    });

  const football: PlayerFootball[] = [];
  const byMatch = new Map<string, { g: number; a: number }>();
  for (const g of goals) {
    const s = byMatch.get(g.match_id) ?? { g: 0, a: 0 };
    if (g.scorer_player_id === player.id) s.g++;
    if (g.assist_player_id === player.id) s.a++;
    byMatch.set(g.match_id, s);
  }
  for (const [mid, s] of byMatch) {
    if (s.g || s.a) {
      football.push({
        match_id: mid,
        week: matchWeek[mid] ?? 0,
        goals: s.g,
        assists: s.a,
      });
    }
  }

  return {
    player,
    team,
    cricketBat,
    cricketBowl,
    football,
    totals: {
      runs: cricketBat.reduce((a, b) => a + b.runs, 0),
      balls: cricketBat.reduce((a, b) => a + b.balls, 0),
      fours: cricketBat.reduce((a, b) => a + b.fours, 0),
      sixes: cricketBat.reduce((a, b) => a + b.sixes, 0),
      wickets: cricketBowl.reduce((a, b) => a + b.wickets, 0),
      bowlRuns: cricketBowl.reduce((a, b) => a + b.runs, 0),
      goals: football.reduce((a, b) => a + b.goals, 0),
      assists: football.reduce((a, b) => a + b.assists, 0),
    },
  };
}
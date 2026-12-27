import { netRunRates, type NrrInnings } from "./cricket-rules";
import type { FootballGoal, Match, Team } from "./types";

export function footballStandings(
  teams: Team[],
  matches: Match[],
  goals: FootballGoal[]
): {
  team_id: string;
  team_name: string;
  played: number;
  won: number;
  lost: number;
  points: number;
  goals_for: number;
  goals_against: number;
}[] {
  const byId = Object.fromEntries(teams.map((t) => [t.id, t.name]));
  const stats = new Map<
    string,
    {
      played: number;
      won: number;
      lost: number;
      points: number;
      gf: number;
      ga: number;
    }
  >();
  for (const t of teams) {
    stats.set(t.id, { played: 0, won: 0, lost: 0, points: 0, gf: 0, ga: 0 });
  }

  const goalsByMatch = new Map<string, FootballGoal[]>();
  for (const g of goals) {
    const list = goalsByMatch.get(g.match_id) ?? [];
    list.push(g);
    goalsByMatch.set(g.match_id, list);
  }

  for (const m of matches.filter(
    (x) => x.sport === "football" && x.status === "completed"
  )) {
    const mg = goalsByMatch.get(m.id) ?? [];
    const aGoals = mg.filter((g) => g.team_id === m.team_a_id).length;
    const bGoals = mg.filter((g) => g.team_id === m.team_b_id).length;
    const sa = stats.get(m.team_a_id)!;
    const sb = stats.get(m.team_b_id)!;
    sa.played++;
    sb.played++;
    sa.gf += aGoals;
    sa.ga += bGoals;
    sb.gf += bGoals;
    sb.ga += aGoals;
    if (aGoals > bGoals) {
      sa.won++;
      sa.points += 3;
      sb.lost++;
    } else if (bGoals > aGoals) {
      sb.won++;
      sb.points += 3;
      sa.lost++;
    }
  }

  return [...stats.entries()]
    .map(([team_id, s]) => ({
      team_id,
      team_name: byId[team_id] ?? "Team",
      played: s.played,
      won: s.won,
      lost: s.lost,
      points: s.points,
      goals_for: s.gf,
      goals_against: s.ga,
    }))
    .sort((a, b) => b.points - a.points || b.goals_for - a.goals_for - (a.goals_for - a.goals_against));
}

export type CricketStandingRow = {
  team_id: string;
  team_name: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  points: number;
  /** Net run rate; null until the team has a completed match. */
  nrr: number | null;
};

/**
 * Win 2, tie (shared points, or a tied super over) 1 each, loss 0.
 * Ranked by points, then net run rate, then wins.
 */
export function cricketStandings(
  teams: Team[],
  matches: Match[],
  innings: NrrInnings[] = [],
  squadSize: (matchId: string, teamId: string) => number = () => 11
): CricketStandingRow[] {
  const byId = Object.fromEntries(teams.map((t) => [t.id, t.name]));
  const stats = new Map<string, { played: number; won: number; lost: number; tied: number; points: number }>();
  for (const t of teams) {
    stats.set(t.id, { played: 0, won: 0, lost: 0, tied: 0, points: 0 });
  }

  const done = matches.filter((x) => x.sport === "cricket" && x.status === "completed");
  for (const m of done) {
    const sa = stats.get(m.team_a_id);
    const sb = stats.get(m.team_b_id);
    if (!sa || !sb) continue;
    sa.played++;
    sb.played++;
    if (!m.winner_team_id) {
      sa.tied++;
      sb.tied++;
      sa.points += 1;
      sb.points += 1;
    } else if (m.winner_team_id === m.team_a_id) {
      sa.won++;
      sa.points += 2;
      sb.lost++;
    } else {
      sb.won++;
      sb.points += 2;
      sa.lost++;
    }
  }

  const nrr = netRunRates(done, innings, squadSize);

  return [...stats.entries()]
    .map(([team_id, s]) => ({
      team_id,
      team_name: byId[team_id] ?? "Team",
      ...s,
      nrr: nrr.get(team_id) ?? null,
    }))
    .sort(
      (a, b) =>
        b.points - a.points || (b.nrr ?? 0) - (a.nrr ?? 0) || b.won - a.won
    );
}

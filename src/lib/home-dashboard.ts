import { getSupabase } from "@/lib/supabase";
import type { NrrInnings } from "@/lib/cricket-rules";
import type { FootballGoal, Match, Team } from "@/lib/types";

export type HomeDashboardData = {
  teams: Team[];
  matches: Match[];
  goals: FootballGoal[];
  /** Cricket innings of this season's matches (for net run rate). */
  innings: NrrInnings[];
  /** "matchId:teamId" → players in that team's squad for the match. */
  squadSizes: Map<string, number>;
};

/** seasonId must be a real UUID — caller checks season exists first */
export async function fetchHomeDashboard(
  seasonId: string
): Promise<HomeDashboardData> {
  const supabase = getSupabase();
  const [t, m, g] = await Promise.all([
    supabase.from("teams").select("*").eq("season_id", seasonId),
    supabase
      .from("matches")
      .select("*")
      .eq("season_id", seasonId)
      .order("week_number")
      .order("created_at"),
    supabase.from("football_goals").select("*"),
  ]);
  if (t.error) throw t.error;
  if (m.error) throw m.error;
  if (g.error) throw g.error;

  const matches = m.data ?? [];
  const matchIds = new Set(matches.map((x) => x.id));
  const goals = (g.data ?? []).filter((x) => matchIds.has(x.match_id));

  const ids = matches.filter((x) => x.sport === "cricket").map((x) => x.id);
  let innings: NrrInnings[] = [];
  const squadSizes = new Map<string, number>();
  if (ids.length > 0) {
    const [inn, sq] = await Promise.all([
      supabase
        .from("cricket_innings")
        .select("match_id, innings_number, batting_team_id, total_runs, total_wickets, total_overs")
        .in("match_id", ids),
      supabase.from("match_squads").select("match_id, players(team_id)").in("match_id", ids),
    ]);
    if (inn.error) throw inn.error;
    if (sq.error) throw sq.error;
    innings = (inn.data ?? []) as NrrInnings[];
    for (const r of (sq.data ?? []) as unknown as { match_id: string; players: { team_id: string } | null }[]) {
      if (!r.players) continue;
      const k = `${r.match_id}:${r.players.team_id}`;
      squadSizes.set(k, (squadSizes.get(k) ?? 0) + 1);
    }
  }

  return {
    teams: t.data ?? [],
    matches,
    goals,
    innings,
    squadSizes,
  };
}
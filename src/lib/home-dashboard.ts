import { getSupabase } from "@/lib/supabase";
import type { FootballGoal, Match, Team } from "@/lib/types";

export type HomeDashboardData = {
  teams: Team[];
  matches: Match[];
  goals: FootballGoal[];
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

  return {
    teams: t.data ?? [],
    matches,
    goals,
  };
}
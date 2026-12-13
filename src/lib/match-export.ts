import { getSupabase } from "./supabase";
import type {
  CricketBatting,
  CricketBowling,
  CricketInnings,
  FootballGoal,
  Match,
  Player,
} from "./types";

export const MATCH_EXPORT_FORMAT = "tournament-match-v1";

export type MatchExportBundle = {
  format: typeof MATCH_EXPORT_FORMAT;
  exported_at: string;
  match: Match;
  squad_player_ids: string[];
  players: Player[];
  football_goals: FootballGoal[];
  cricket_innings: CricketInnings[];
  cricket_batting: CricketBatting[];
  cricket_bowling: CricketBowling[];
};

export function bundleToText(bundle: MatchExportBundle): string {
  const header = `# Tournament match export (${MATCH_EXPORT_FORMAT})
# Human-readable summary below; keep the JSON block unchanged for re-import.

`;
  const summary = summarize(bundle);
  const json = JSON.stringify(bundle, null, 2);
  return `${header}${summary}\n--- JSON (do not edit IDs if re-importing) ---\n${json}`;
}

function summarize(b: MatchExportBundle): string {
  const pa = b.players.filter((p) => p.team_id === b.match.team_a_id);
  const pb = b.players.filter((p) => p.team_id === b.match.team_b_id);
  let s = `Week: ${b.match.week_number}\nSport: ${b.match.sport}\nStatus: ${b.match.status}\n`;
  s += `Squad size: ${b.squad_player_ids.length}\n`;
  if (b.match.sport === "football") {
    s += `Goals: ${b.football_goals.length}\n`;
  }
  if (b.match.sport === "cricket") {
    s += `Innings: ${b.cricket_innings.length}\n`;
    for (const inn of b.cricket_innings) {
      s += `  Innings ${inn.innings_number}: ${inn.total_runs}/${inn.total_wickets} (${inn.total_overs} ov)\n`;
    }
  }
  s += `Players A: ${pa.length}, Players B: ${pb.length}\n`;
  return s;
}

export function parseMatchExport(text: string): MatchExportBundle {
  const jsonStart = text.indexOf("{");
  if (jsonStart < 0) throw new Error("No JSON found in file");
  const parsed = JSON.parse(text.slice(jsonStart)) as MatchExportBundle;
  if (parsed.format !== MATCH_EXPORT_FORMAT) {
    throw new Error(`Expected format ${MATCH_EXPORT_FORMAT}`);
  }
  return parsed;
}

export async function fetchMatchBundle(
  matchId: string
): Promise<MatchExportBundle> {
  const supabase = getSupabase();
  const { data: match } = await supabase
    .from("matches")
    .select("*")
    .eq("id", matchId)
    .single();
  if (!match) throw new Error("Match not found");

  const { data: squad } = await supabase
    .from("match_squads")
    .select("player_id")
    .eq("match_id", matchId);

  const teamIds = [match.team_a_id, match.team_b_id];
  const { data: players } = await supabase
    .from("players")
    .select("*")
    .in("team_id", teamIds);

  const { data: goals } = await supabase
    .from("football_goals")
    .select("*")
    .eq("match_id", matchId)
    .order("created_at");

  const { data: innings } = await supabase
    .from("cricket_innings")
    .select("*")
    .eq("match_id", matchId)
    .order("innings_number");

  const innIds = (innings ?? []).map((i) => i.id);
  let batting: CricketBatting[] = [];
  let bowling: CricketBowling[] = [];
  if (innIds.length) {
    const [b, w] = await Promise.all([
      supabase.from("cricket_batting").select("*").in("innings_id", innIds),
      supabase.from("cricket_bowling").select("*").in("innings_id", innIds),
    ]);
    batting = (b.data ?? []) as CricketBatting[];
    bowling = (w.data ?? []) as CricketBowling[];
  }

  return {
    format: MATCH_EXPORT_FORMAT,
    exported_at: new Date().toISOString(),
    match: match as Match,
    squad_player_ids: (squad ?? []).map((s) => s.player_id),
    players: (players ?? []) as Player[],
    football_goals: (goals ?? []) as FootballGoal[],
    cricket_innings: (innings ?? []) as CricketInnings[],
    cricket_batting: batting,
    cricket_bowling: bowling,
  };
}

export function downloadMatchFile(bundle: MatchExportBundle, filename: string) {
  const blob = new Blob([bundleToText(bundle)], {
    type: "text/plain;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
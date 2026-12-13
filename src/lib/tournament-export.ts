import type {
  CricketBatting,
  CricketBowling,
  CricketInnings,
  FootballGoal,
  Match,
  Player,
  Season,
  Team,
} from "./types";
import { fetchMatchBundle } from "./match-export";

export const TOURNAMENT_EXPORT_FORMAT = "tournament-season-v1";

export type TournamentBundle = {
  format: typeof TOURNAMENT_EXPORT_FORMAT;
  exported_at: string;
  season: Season;
  teams: Team[];
  players: Player[];
  matches: Match[];
  match_squads: { match_id: string; player_id: string }[];
  football_goals: FootballGoal[];
  cricket_innings: CricketInnings[];
  cricket_batting: CricketBatting[];
  cricket_bowling: CricketBowling[];
};

export function tournamentToText(b: TournamentBundle): string {
  const summary = `# Tournament backup (${TOURNAMENT_EXPORT_FORMAT})
Season: ${b.season.name}
Teams: ${b.teams.map((t) => t.name).join(", ")}
Players: ${b.players.length}
Matches: ${b.matches.length}

--- JSON (keep IDs for restore) ---
`;
  return summary + JSON.stringify(b, null, 2);
}

export function parseTournamentExport(text: string): TournamentBundle {
  const i = text.indexOf("{");
  if (i < 0) throw new Error("No JSON in file");
  const b = JSON.parse(text.slice(i)) as TournamentBundle;
  if (b.format !== TOURNAMENT_EXPORT_FORMAT) {
    throw new Error(`Expected ${TOURNAMENT_EXPORT_FORMAT}`);
  }
  return b;
}

export function downloadTournamentFile(b: TournamentBundle, name: string) {
  const blob = new Blob([tournamentToText(b)], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export async function fetchTournamentBundle(
  seasonId: string
): Promise<TournamentBundle> {
  const { getSupabase } = await import("./supabase");
  const supabase = getSupabase();

  const { data: season } = await supabase
    .from("seasons")
    .select("*")
    .eq("id", seasonId)
    .single();
  if (!season) throw new Error("Season not found");

  const { data: teams } = await supabase
    .from("teams")
    .select("*")
    .eq("season_id", seasonId);
  const teamIds = (teams ?? []).map((t) => t.id);
  const { data: players } = await supabase
    .from("players")
    .select("*")
    .in("team_id", teamIds.length ? teamIds : ["00000000-0000-0000-0000-000000000000"]);

  const { data: matches } = await supabase
    .from("matches")
    .select("*")
    .eq("season_id", seasonId);

  const mids = (matches ?? []).map((m) => m.id);
  const { data: squads } = await supabase
    .from("match_squads")
    .select("match_id, player_id")
    .in("match_id", mids.length ? mids : ["00000000-0000-0000-0000-000000000000"]);

  const football_goals: FootballGoal[] = [];
  const cricket_innings: CricketInnings[] = [];
  const cricket_batting: CricketBatting[] = [];
  const cricket_bowling: CricketBowling[] = [];

  for (const mid of mids) {
    const mb = await fetchMatchBundle(mid);
    football_goals.push(...mb.football_goals);
    cricket_innings.push(...mb.cricket_innings);
    cricket_batting.push(...mb.cricket_batting);
    cricket_bowling.push(...mb.cricket_bowling);
  }

  return {
    format: TOURNAMENT_EXPORT_FORMAT,
    exported_at: new Date().toISOString(),
    season: season as Season,
    teams: (teams ?? []) as Team[],
    players: (players ?? []) as Player[],
    matches: (matches ?? []) as Match[],
    match_squads: squads ?? [],
    football_goals,
    cricket_innings,
    cricket_batting,
    cricket_bowling,
  };
}
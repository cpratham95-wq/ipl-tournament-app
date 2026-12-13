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
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MatchExportBundle } from "./match-export";

/** Re-target a backup file at the match page you are on (new match UUID after reset). */
export function remapMatchBundleToTarget(
  bundle: MatchExportBundle,
  targetMatchId: string
): MatchExportBundle {
  if (bundle.match.id === targetMatchId) return bundle;
  const oldMatchId = bundle.match.id;
  return {
    ...bundle,
    match: { ...bundle.match, id: targetMatchId },
    football_goals: bundle.football_goals.map((g) => ({
      ...g,
      match_id: targetMatchId,
    })),
    cricket_innings: bundle.cricket_innings.map((i) => ({
      ...i,
      match_id: targetMatchId,
    })),
    squad_player_ids: bundle.squad_player_ids,
    _remapped_from: oldMatchId,
  } as MatchExportBundle & { _remapped_from?: string };
}

export async function importMatchBundle(
  supabase: SupabaseClient,
  matchId: string,
  bundle: MatchExportBundle,
  opts?: { allowRemap?: boolean }
) {
  let data = bundle;
  if (bundle.match.id !== matchId) {
    if (!opts?.allowRemap) {
      throw new Error(
        `File is for a different match (${bundle.match.id.slice(0, 8)}…). ` +
          `Use "Import here" on the match you want, or restore the full tournament backup under Teams.`
      );
    }
    data = remapMatchBundleToTarget(bundle, matchId);
  }

  const { data: inn } = await supabase
    .from("cricket_innings")
    .select("id")
    .eq("match_id", matchId);
  const innIds = (inn ?? []).map((i) => i.id);

  if (innIds.length) {
    await supabase
      .from("cricket_events")
      .delete()
      .in("innings_id", innIds)
      .then(() => undefined, () => undefined);
    await supabase.from("cricket_batting").delete().in("innings_id", innIds);
    await supabase.from("cricket_bowling").delete().in("innings_id", innIds);
  }
  await supabase.from("cricket_innings").delete().eq("match_id", matchId);
  await supabase.from("football_goals").delete().eq("match_id", matchId);
  await supabase.from("match_squads").delete().eq("match_id", matchId);

  const m = data.match;
  const { error: mu } = await supabase
    .from("matches")
    .update({
      week_number: m.week_number,
      sport: m.sport,
      team_a_id: m.team_a_id,
      team_b_id: m.team_b_id,
      status: m.status,
      team_a_overs: m.team_a_overs,
      team_b_overs: m.team_b_overs,
      winner_team_id: m.winner_team_id,
      notes: m.notes,
    })
    .eq("id", matchId);
  if (mu) throw mu;

  if (data.squad_player_ids.length) {
    const { error: sq } = await supabase.from("match_squads").insert(
      data.squad_player_ids.map((player_id) => ({
        match_id: matchId,
        player_id,
      }))
    );
    if (sq) throw sq;
  }

  if (data.football_goals.length) {
    const { error: g } = await supabase
      .from("football_goals")
      .insert(data.football_goals);
    if (g) throw g;
  }

  if (data.cricket_innings.length) {
    const { error: ci } = await supabase
      .from("cricket_innings")
      .insert(data.cricket_innings);
    if (ci) throw ci;
  }
  if (data.cricket_batting.length) {
    const { error: cb } = await supabase
      .from("cricket_batting")
      .insert(data.cricket_batting);
    if (cb) throw cb;
  }
  if (data.cricket_bowling.length) {
    const { error: cw } = await supabase
      .from("cricket_bowling")
      .insert(data.cricket_bowling);
    if (cw) throw cw;
  }
}
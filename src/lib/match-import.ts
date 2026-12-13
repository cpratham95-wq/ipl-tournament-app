import type { SupabaseClient } from "@supabase/supabase-js";
import type { MatchExportBundle } from "./match-export";

export async function importMatchBundle(
  supabase: SupabaseClient,
  matchId: string,
  bundle: MatchExportBundle
) {
  if (bundle.match.id !== matchId) {
    throw new Error(
      `File is for match ${bundle.match.id}; open the correct match page to import.`
    );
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

  const m = bundle.match;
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

  if (bundle.squad_player_ids.length) {
    const { error: sq } = await supabase.from("match_squads").insert(
      bundle.squad_player_ids.map((player_id) => ({
        match_id: matchId,
        player_id,
      }))
    );
    if (sq) throw sq;
  }

  if (bundle.football_goals.length) {
    const { error: g } = await supabase
      .from("football_goals")
      .insert(bundle.football_goals);
    if (g) throw g;
  }

  if (bundle.cricket_innings.length) {
    const { error: ci } = await supabase
      .from("cricket_innings")
      .insert(bundle.cricket_innings);
    if (ci) throw ci;
  }
  if (bundle.cricket_batting.length) {
    const { error: cb } = await supabase
      .from("cricket_batting")
      .insert(bundle.cricket_batting);
    if (cb) throw cb;
  }
  if (bundle.cricket_bowling.length) {
    const { error: cw } = await supabase
      .from("cricket_bowling")
      .insert(bundle.cricket_bowling);
    if (cw) throw cw;
  }
}
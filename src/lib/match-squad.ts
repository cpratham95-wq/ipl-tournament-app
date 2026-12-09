import type { SupabaseClient } from "@supabase/supabase-js";

export async function loadSquadPlayerIds(
  supabase: SupabaseClient,
  matchId: string
): Promise<Set<string>> {
  const { data } = await supabase
    .from("match_squads")
    .select("player_id")
    .eq("match_id", matchId);
  return new Set((data ?? []).map((r) => r.player_id));
}

export async function saveSquad(
  supabase: SupabaseClient,
  matchId: string,
  playerIds: string[]
) {
  await supabase.from("match_squads").delete().eq("match_id", matchId);
  if (playerIds.length === 0) return;
  await supabase
    .from("match_squads")
    .insert(playerIds.map((player_id) => ({ match_id: matchId, player_id })));
}
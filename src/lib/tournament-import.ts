import type { SupabaseClient } from "@supabase/supabase-js";
import type { TournamentBundle } from "./tournament-export";

/**
 * Restores teams, players, matches and all stats into the current season.
 * Replaces existing season roster & match data (same player/team UUIDs as in file).
 */
export async function importTournamentBundle(
  supabase: SupabaseClient,
  currentSeasonId: string,
  bundle: TournamentBundle
) {
  const { data: existingMatches } = await supabase
    .from("matches")
    .select("id")
    .eq("season_id", currentSeasonId);
  const mids = (existingMatches ?? []).map((m) => m.id);

  for (const matchId of mids) {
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
      await supabase
        .from("cricket_batting")
        .delete()
        .in("innings_id", innIds);
      await supabase
        .from("cricket_bowling")
        .delete()
        .in("innings_id", innIds);
    }
    await supabase.from("cricket_innings").delete().eq("match_id", matchId);
    await supabase.from("football_goals").delete().eq("match_id", matchId);
    await supabase.from("match_squads").delete().eq("match_id", matchId);
  }
  await supabase.from("matches").delete().eq("season_id", currentSeasonId);

  const { data: oldTeams } = await supabase
    .from("teams")
    .select("id")
    .eq("season_id", currentSeasonId);
  const oldTeamIds = (oldTeams ?? []).map((t) => t.id);
  if (oldTeamIds.length) {
    await supabase.from("players").delete().in("team_id", oldTeamIds);
    await supabase.from("teams").delete().eq("season_id", currentSeasonId);
  }

  await supabase
    .from("seasons")
    .update({ name: bundle.season.name })
    .eq("id", currentSeasonId);

  const teams = bundle.teams.map((t) => ({
    ...t,
    season_id: currentSeasonId,
  }));
  if (teams.length) {
    const { error } = await supabase.from("teams").insert(teams);
    if (error) throw error;
  }

  if (bundle.players.length) {
    const { error } = await supabase.from("players").insert(bundle.players);
    if (error) throw error;
  }

  const matches = bundle.matches.map((m) => ({
    ...m,
    season_id: currentSeasonId,
  }));
  if (matches.length) {
    const { error } = await supabase.from("matches").insert(matches);
    if (error) throw error;
  }

  if (bundle.match_squads.length) {
    const { error } = await supabase
      .from("match_squads")
      .insert(bundle.match_squads);
    if (error) throw error;
  }
  if (bundle.football_goals.length) {
    const { error } = await supabase
      .from("football_goals")
      .insert(bundle.football_goals);
    if (error) throw error;
  }
  if (bundle.cricket_innings.length) {
    const { error } = await supabase
      .from("cricket_innings")
      .insert(bundle.cricket_innings);
    if (error) throw error;
  }
  if (bundle.cricket_batting.length) {
    const { error } = await supabase
      .from("cricket_batting")
      .insert(bundle.cricket_batting);
    if (error) throw error;
  }
  if (bundle.cricket_bowling.length) {
    const { error } = await supabase
      .from("cricket_bowling")
      .insert(bundle.cricket_bowling);
    if (error) throw error;
  }
}
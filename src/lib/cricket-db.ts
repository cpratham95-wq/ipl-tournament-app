import type { SupabaseClient } from "@supabase/supabase-js";
import { addBallToOvers } from "./cricket";
import type { CricketBatting, CricketBowling } from "./types";

export async function ensureBatting(
  supabase: SupabaseClient,
  inningsId: string,
  playerId: string,
  battingOrder: number
): Promise<CricketBatting> {
  const { data: existing } = await supabase
    .from("cricket_batting")
    .select("*")
    .eq("innings_id", inningsId)
    .eq("player_id", playerId)
    .maybeSingle();
  if (existing) return existing as CricketBatting;

  const { data, error } = await supabase
    .from("cricket_batting")
    .insert({
      innings_id: inningsId,
      player_id: playerId,
      batting_order: battingOrder,
    })
    .select()
    .single();
  if (error) throw error;
  return data as CricketBatting;
}

export async function ensureBowling(
  supabase: SupabaseClient,
  inningsId: string,
  playerId: string
): Promise<CricketBowling> {
  const { data: existing } = await supabase
    .from("cricket_bowling")
    .select("*")
    .eq("innings_id", inningsId)
    .eq("player_id", playerId)
    .maybeSingle();
  if (existing) return existing as CricketBowling;

  const { data, error } = await supabase
    .from("cricket_bowling")
    .insert({ innings_id: inningsId, player_id: playerId })
    .select()
    .single();
  if (error) throw error;
  return data as CricketBowling;
}

export async function addRuns(
  supabase: SupabaseClient,
  inningsId: string,
  strikerId: string,
  bowlerId: string,
  runs: number,
  battingOrder: number
) {
  const bat = await ensureBatting(supabase, inningsId, strikerId, battingOrder);
  const bowl = await ensureBowling(supabase, inningsId, bowlerId);

  const fours = runs === 4 ? bat.fours + 1 : bat.fours;
  const sixes = runs === 6 ? bat.sixes + 1 : bat.sixes;

  await supabase
    .from("cricket_batting")
    .update({
      runs: bat.runs + runs,
      balls: bat.balls + 1,
      fours,
      sixes,
    })
    .eq("id", bat.id);

  await supabase
    .from("cricket_bowling")
    .update({
      runs_conceded: bowl.runs_conceded + runs,
      overs: addBallToOvers(bowl.overs),
    })
    .eq("id", bowl.id);

  const { data: inn } = await supabase
    .from("cricket_innings")
    .select("total_runs, total_overs")
    .eq("id", inningsId)
    .single();

  if (inn) {
    await supabase
      .from("cricket_innings")
      .update({
        total_runs: inn.total_runs + runs,
        total_overs: addBallToOvers(inn.total_overs),
      })
      .eq("id", inningsId);
  }
}

export async function addExtra(
  supabase: SupabaseClient,
  inningsId: string,
  bowlerId: string,
  runs: number
) {
  const bowl = await ensureBowling(supabase, inningsId, bowlerId);
  await supabase
    .from("cricket_bowling")
    .update({ runs_conceded: bowl.runs_conceded + runs })
    .eq("id", bowl.id);

  const { data: inn } = await supabase
    .from("cricket_innings")
    .select("total_runs, extras")
    .eq("id", inningsId)
    .single();
  if (inn) {
    await supabase
      .from("cricket_innings")
      .update({
        total_runs: inn.total_runs + runs,
        extras: inn.extras + runs,
      })
      .eq("id", inningsId);
  }
}

export async function recordWicket(
  supabase: SupabaseClient,
  inningsId: string,
  outId: string,
  bowlerId: string,
  dismissal: string
) {
  const bowl = await ensureBowling(supabase, inningsId, bowlerId);
  let { data: batRow } = await supabase
    .from("cricket_batting")
    .select("*")
    .eq("innings_id", inningsId)
    .eq("player_id", outId)
    .maybeSingle();

  if (!batRow) {
    batRow = await ensureBatting(supabase, inningsId, outId, 99);
  }

  if (batRow) {
    await supabase
      .from("cricket_batting")
      .update({
        balls: batRow.balls + 1,
        dismissal,
        bowler_player_id: bowlerId,
      })
      .eq("id", batRow.id);
  }

  await supabase
    .from("cricket_bowling")
    .update({
      wickets: bowl.wickets + 1,
      overs: addBallToOvers(bowl.overs),
    })
    .eq("id", bowl.id);

  const { data: inn } = await supabase
    .from("cricket_innings")
    .select("total_wickets, total_overs")
    .eq("id", inningsId)
    .single();
  if (inn) {
    await supabase
      .from("cricket_innings")
      .update({
        total_wickets: inn.total_wickets + 1,
        total_overs: addBallToOvers(inn.total_overs),
      })
      .eq("id", inningsId);
  }
}
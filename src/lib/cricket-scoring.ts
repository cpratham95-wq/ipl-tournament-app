import type { SupabaseClient } from "@supabase/supabase-js";
import { addBallToOvers } from "./cricket";
import type { CricketLiveState } from "./cricket-live";
import type { CricketBatting, CricketBowling } from "./types";

export type DismissalKind =
  | "bowled"
  | "caught"
  | "run_out"
  | "retired_hurt";

type RowSnap = {
  batting: Record<string, CricketBatting>;
  bowling: Record<string, CricketBowling>;
  innings: {
    total_runs: number;
    total_wickets: number;
    total_overs: number;
    extras: number;
  };
};

async function snap(
  supabase: SupabaseClient,
  inningsId: string
): Promise<RowSnap> {
  const { data: inn } = await supabase
    .from("cricket_innings")
    .select("total_runs, total_wickets, total_overs, extras")
    .eq("id", inningsId)
    .single();
  const { data: bat } = await supabase
    .from("cricket_batting")
    .select("*")
    .eq("innings_id", inningsId);
  const { data: bowl } = await supabase
    .from("cricket_bowling")
    .select("*")
    .eq("innings_id", inningsId);
  const batting: Record<string, CricketBatting> = {};
  for (const r of bat ?? []) batting[r.player_id] = r as CricketBatting;
  const bowling: Record<string, CricketBowling> = {};
  for (const r of bowl ?? []) bowling[r.player_id] = r as CricketBowling;
  return {
    batting,
    bowling,
    innings: inn ?? {
      total_runs: 0,
      total_wickets: 0,
      total_overs: 0,
      extras: 0,
    },
  };
}

async function ensureBatting(
  supabase: SupabaseClient,
  inningsId: string,
  playerId: string,
  order: number
): Promise<CricketBatting> {
  const { data: ex } = await supabase
    .from("cricket_batting")
    .select("*")
    .eq("innings_id", inningsId)
    .eq("player_id", playerId)
    .maybeSingle();
  if (ex) return ex as CricketBatting;
  const { data, error } = await supabase
    .from("cricket_batting")
    .insert({
      innings_id: inningsId,
      player_id: playerId,
      batting_order: order,
    })
    .select()
    .single();
  if (error) throw error;
  return data as CricketBatting;
}

async function ensureBowling(
  supabase: SupabaseClient,
  inningsId: string,
  playerId: string
): Promise<CricketBowling> {
  const { data: ex } = await supabase
    .from("cricket_bowling")
    .select("*")
    .eq("innings_id", inningsId)
    .eq("player_id", playerId)
    .maybeSingle();
  if (ex) return ex as CricketBowling;
  const { data, error } = await supabase
    .from("cricket_bowling")
    .insert({ innings_id: inningsId, player_id: playerId })
    .select()
    .single();
  if (error) throw error;
  return data as CricketBowling;
}

async function saveEvent(
  supabase: SupabaseClient,
  inningsId: string,
  eventType: string,
  payload: object
) {
  const { error } = await supabase.from("cricket_events").insert({
    innings_id: inningsId,
    event_type: eventType,
    payload,
  });
  if (error) throw error;
}

export async function undoLastCricketEvent(
  supabase: SupabaseClient,
  inningsId: string
): Promise<CricketLiveState | null> {
  const { data: ev } = await supabase
    .from("cricket_events")
    .select("*")
    .eq("innings_id", inningsId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!ev) return null;
  const p = ev.payload as {
    liveBefore: CricketLiveState;
    snapBefore: RowSnap;
  };

  const { snapBefore, liveBefore } = p;
  await supabase
    .from("cricket_innings")
    .update(snapBefore.innings)
    .eq("id", inningsId);

  const { data: curBat } = await supabase
    .from("cricket_batting")
    .select("id")
    .eq("innings_id", inningsId);
  const snapBatIds = new Set(Object.values(snapBefore.batting).map((r) => r.id));
  for (const r of curBat ?? []) {
    if (!snapBatIds.has(r.id)) {
      await supabase.from("cricket_batting").delete().eq("id", r.id);
    }
  }
  for (const row of Object.values(snapBefore.batting)) {
    await supabase.from("cricket_batting").update(row).eq("id", row.id);
  }
  const { data: curBowl } = await supabase
    .from("cricket_bowling")
    .select("id")
    .eq("innings_id", inningsId);
  const snapBowlIds = new Set(Object.values(snapBefore.bowling).map((r) => r.id));
  for (const r of curBowl ?? []) {
    if (!snapBowlIds.has(r.id)) {
      await supabase.from("cricket_bowling").delete().eq("id", r.id);
    }
  }
  for (const row of Object.values(snapBefore.bowling)) {
    await supabase.from("cricket_bowling").update(row).eq("id", row.id);
  }

  await supabase.from("cricket_events").delete().eq("id", ev.id);
  return liveBefore;
}

type ScoreCtx = {
  inningsId: string;
  strikerId: string;
  bowlerId: string;
  strikerOrder: number;
  liveBefore: CricketLiveState;
};

async function beginEvent(
  supabase: SupabaseClient,
  inningsId: string
): Promise<RowSnap> {
  return snap(supabase, inningsId);
}

export async function scoreLegalRuns(
  supabase: SupabaseClient,
  ctx: ScoreCtx,
  runs: number
) {
  const before = await beginEvent(supabase, ctx.inningsId);
  const bat = await ensureBatting(
    supabase,
    ctx.inningsId,
    ctx.strikerId,
    ctx.strikerOrder
  );
  const bowl = await ensureBowling(supabase, ctx.inningsId, ctx.bowlerId);

  await supabase
    .from("cricket_batting")
    .update({
      runs: bat.runs + runs,
      balls: bat.balls + 1,
      fours: bat.fours + (runs === 4 ? 1 : 0),
      sixes: bat.sixes + (runs === 6 ? 1 : 0),
    })
    .eq("id", bat.id);

  await supabase
    .from("cricket_bowling")
    .update({
      runs_conceded: bowl.runs_conceded + runs,
      overs: addBallToOvers(bowl.overs),
    })
    .eq("id", bowl.id);

  const inn = before.innings;
  await supabase
    .from("cricket_innings")
    .update({
      total_runs: inn.total_runs + runs,
      total_overs: addBallToOvers(inn.total_overs),
    })
    .eq("id", ctx.inningsId);

  await saveEvent(supabase, ctx.inningsId, "legal_runs", {
    liveBefore: ctx.liveBefore,
    snapBefore: before,
    runs,
  });
}

export async function scoreWide(
  supabase: SupabaseClient,
  ctx: Pick<ScoreCtx, "inningsId" | "liveBefore"> & { bowlerId: string },
  wideRuns = 1
) {
  const before = await beginEvent(supabase, ctx.inningsId);
  const bowl = await ensureBowling(supabase, ctx.inningsId, ctx.bowlerId);
  await supabase
    .from("cricket_bowling")
    .update({ runs_conceded: bowl.runs_conceded + wideRuns })
    .eq("id", bowl.id);
  const inn = before.innings;
  await supabase
    .from("cricket_innings")
    .update({
      total_runs: inn.total_runs + wideRuns,
      extras: inn.extras + wideRuns,
    })
    .eq("id", ctx.inningsId);
  await saveEvent(supabase, ctx.inningsId, "wide", {
    liveBefore: ctx.liveBefore,
    snapBefore: before,
    wideRuns,
  });
}

export async function scoreNoBallRuns(
  supabase: SupabaseClient,
  ctx: ScoreCtx,
  batRuns: number
) {
  const before = await beginEvent(supabase, ctx.inningsId);
  const bat = await ensureBatting(
    supabase,
    ctx.inningsId,
    ctx.strikerId,
    ctx.strikerOrder
  );
  const bowl = await ensureBowling(supabase, ctx.inningsId, ctx.bowlerId);
  const penalty = 1;
  const addToBat = batRuns;
  await supabase
    .from("cricket_batting")
    .update({
      runs: bat.runs + addToBat,
      fours: bat.fours + (batRuns === 4 ? 1 : 0),
      sixes: bat.sixes + (batRuns === 6 ? 1 : 0),
    })
    .eq("id", bat.id);
  await supabase
    .from("cricket_bowling")
    .update({
      runs_conceded: bowl.runs_conceded + penalty + addToBat,
    })
    .eq("id", bowl.id);
  const inn = before.innings;
  await supabase
    .from("cricket_innings")
    .update({
      total_runs: inn.total_runs + penalty + addToBat,
      extras: inn.extras + penalty,
    })
    .eq("id", ctx.inningsId);
  await saveEvent(supabase, ctx.inningsId, "no_ball_runs", {
    liveBefore: ctx.liveBefore,
    snapBefore: before,
    batRuns,
  });
}

export async function scoreDismissal(
  supabase: SupabaseClient,
  ctx: ScoreCtx & {
    outId: string;
    kind: DismissalKind;
    fielderId?: string;
    runsBeforeOut: number;
    legalBall: boolean;
    creditBowlerWicket: boolean;
    dismissalLabel: string;
  }
) {
  const before = await beginEvent(supabase, ctx.inningsId);

  if (ctx.runsBeforeOut > 0) {
    const bat = await ensureBatting(
      supabase,
      ctx.inningsId,
      ctx.strikerId,
      ctx.strikerOrder
    );
    await supabase
      .from("cricket_batting")
      .update({ runs: bat.runs + ctx.runsBeforeOut })
      .eq("id", bat.id);
  }

  const batOut = await ensureBatting(
    supabase,
    ctx.inningsId,
    ctx.outId,
    ctx.strikerOrder
  );
  const bowl = await ensureBowling(supabase, ctx.inningsId, ctx.bowlerId);

  const batUpdate: Record<string, unknown> = {
    dismissal: ctx.dismissalLabel,
    bowler_player_id: ctx.creditBowlerWicket ? ctx.bowlerId : null,
  };
  if (ctx.fielderId) batUpdate.fielder_player_id = ctx.fielderId;
  if (ctx.legalBall) batUpdate.balls = batOut.balls + 1;

  await supabase
    .from("cricket_batting")
    .update(batUpdate)
    .eq("id", batOut.id);

  const bowlUpdate: Record<string, unknown> = {
    runs_conceded: bowl.runs_conceded + ctx.runsBeforeOut,
  };
  if (ctx.legalBall) bowlUpdate.overs = addBallToOvers(bowl.overs);
  if (ctx.creditBowlerWicket) bowlUpdate.wickets = bowl.wickets + 1;
  await supabase.from("cricket_bowling").update(bowlUpdate).eq("id", bowl.id);

  const inn = before.innings;
  const innUpdate: Record<string, unknown> = {
    total_runs: inn.total_runs + ctx.runsBeforeOut,
  };
  if (ctx.legalBall) innUpdate.total_overs = addBallToOvers(inn.total_overs);
  if (ctx.kind !== "retired_hurt") {
    innUpdate.total_wickets = inn.total_wickets + 1;
  }
  await supabase.from("cricket_innings").update(innUpdate).eq("id", ctx.inningsId);

  await saveEvent(supabase, ctx.inningsId, "dismissal", {
    liveBefore: ctx.liveBefore,
    snapBefore: before,
    kind: ctx.kind,
  });
}

export async function scoreRetireHurt(
  supabase: SupabaseClient,
  ctx: ScoreCtx & { outId: string }
) {
  const before = await beginEvent(supabase, ctx.inningsId);
  const batOut = await ensureBatting(
    supabase,
    ctx.inningsId,
    ctx.outId,
    ctx.strikerOrder
  );
  await supabase
    .from("cricket_batting")
    .update({ dismissal: "retired hurt" })
    .eq("id", batOut.id);
  await saveEvent(supabase, ctx.inningsId, "retire_hurt", {
    liveBefore: ctx.liveBefore,
    snapBefore: before,
  });
}
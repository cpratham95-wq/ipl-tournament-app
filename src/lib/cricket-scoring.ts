import type { SupabaseClient } from "@supabase/supabase-js";
import type { CricketLiveState } from "./cricket-live";
import type { CricketBatting, CricketBowling, CricketInnings } from "./types";

// Each scoring action is a single Postgres function call (see
// supabase/migrations/*_cricket_scoring_rpc.sql). The function snapshots the
// innings for Undo, applies the change atomically, logs the event and returns
// the match scorecard, so callers don't need to refetch.

export type { DismissalKind } from "./cricket-rules";
import type { DismissalKind } from "./cricket-rules";

export type MatchScoreState = {
  innings: CricketInnings[];
  batting: CricketBatting[];
  bowling: CricketBowling[];
};

type ScoreCtx = {
  inningsId: string;
  strikerId: string;
  bowlerId: string;
  strikerOrder: number;
  liveBefore: CricketLiveState;
  /** State to save on the innings once this ball is recorded. */
  liveAfter: CricketLiveState;
};

async function call<T>(
  supabase: SupabaseClient,
  fn: string,
  args: Record<string, unknown>
): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}

export function scoreLegalRuns(
  supabase: SupabaseClient,
  ctx: ScoreCtx,
  runs: number,
  maiden = false
) {
  return call<MatchScoreState>(supabase, "cricket_score_legal_runs", {
    p_innings_id: ctx.inningsId,
    p_striker_id: ctx.strikerId,
    p_striker_order: ctx.strikerOrder,
    p_bowler_id: ctx.bowlerId,
    p_runs: runs,
    p_live_before: ctx.liveBefore,
    p_live_after: ctx.liveAfter,
    p_maiden: maiden,
  });
}

export function scoreWide(
  supabase: SupabaseClient,
  ctx: Pick<ScoreCtx, "inningsId" | "liveBefore" | "liveAfter"> & {
    bowlerId: string;
  },
  wideRuns = 1
) {
  return call<MatchScoreState>(supabase, "cricket_score_wide", {
    p_innings_id: ctx.inningsId,
    p_bowler_id: ctx.bowlerId,
    p_wide_runs: wideRuns,
    p_live_before: ctx.liveBefore,
    p_live_after: ctx.liveAfter,
  });
}

export function scoreNoBallRuns(
  supabase: SupabaseClient,
  ctx: ScoreCtx,
  batRuns: number
) {
  return call<MatchScoreState>(supabase, "cricket_score_no_ball", {
    p_innings_id: ctx.inningsId,
    p_striker_id: ctx.strikerId,
    p_striker_order: ctx.strikerOrder,
    p_bowler_id: ctx.bowlerId,
    p_bat_runs: batRuns,
    p_live_before: ctx.liveBefore,
    p_live_after: ctx.liveAfter,
  });
}

export function scoreDismissal(
  supabase: SupabaseClient,
  ctx: ScoreCtx & {
    outId: string;
    kind: DismissalKind;
    fielderId?: string;
    runsBeforeOut: number;
    legalBall: boolean;
    creditBowlerWicket: boolean;
    dismissalLabel: string;
    /** Run out off a no ball: adds the 1-run no-ball penalty. */
    noBall?: boolean;
    /** This ball completed a 0-run over. */
    maiden?: boolean;
  }
) {
  return call<MatchScoreState>(supabase, "cricket_score_dismissal", {
    p_innings_id: ctx.inningsId,
    p_striker_id: ctx.strikerId,
    p_striker_order: ctx.strikerOrder,
    p_bowler_id: ctx.bowlerId,
    p_out_id: ctx.outId,
    p_kind: ctx.kind,
    p_fielder_id: ctx.fielderId ?? null,
    p_runs_before_out: ctx.runsBeforeOut,
    p_legal_ball: ctx.legalBall,
    p_credit_bowler: ctx.creditBowlerWicket,
    p_dismissal_label: ctx.dismissalLabel,
    p_live_before: ctx.liveBefore,
    p_live_after: ctx.liveAfter,
    p_no_ball: ctx.noBall ?? false,
    p_maiden: ctx.maiden ?? false,
  });
}

export function scoreRetireHurt(
  supabase: SupabaseClient,
  ctx: ScoreCtx & { outId: string }
) {
  return call<MatchScoreState>(supabase, "cricket_score_retire_hurt", {
    p_innings_id: ctx.inningsId,
    p_out_id: ctx.outId,
    p_striker_order: ctx.strikerOrder,
    p_live_before: ctx.liveBefore,
    p_live_after: ctx.liveAfter,
  });
}

/** Reverts the latest event. `liveBefore` is null when there was nothing to undo. */
export async function undoLastCricketEvent(
  supabase: SupabaseClient,
  inningsId: string
): Promise<{ liveBefore: CricketLiveState | null; state: MatchScoreState }> {
  const r = await call<{
    live_before: CricketLiveState | null;
    state: MatchScoreState;
  }>(supabase, "cricket_undo_last", { p_innings_id: inningsId });
  return { liveBefore: r.live_before, state: r.state };
}

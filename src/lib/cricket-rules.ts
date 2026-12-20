// Match rules for the tournament's turf cricket (see README "Cricket rules").
// Pure functions: no I/O, so they can be unit-tested and shared by pages.

import { oversToBalls } from "./cricket";

export type InningsLike = {
  innings_number: number;
  batting_team_id: string;
  total_runs: number;
  total_wickets: number;
  total_overs: number;
};

export type MatchRules = {
  oversLimit: number | null;
  oversPerBowler: number;
};

export const SUPER_OVER_BALLS = 6;
export const SUPER_OVER_WICKETS = 2;

export const isSuperOver = (n: number) => n >= 3;

/** Legal balls allowed in innings n (null = no limit). */
export function maxBalls(n: number, rules: MatchRules): number | null {
  if (isSuperOver(n)) return SUPER_OVER_BALLS;
  return rules.oversLimit ? rules.oversLimit * 6 : null;
}

/** Wickets that end innings n: squad − 1 (no last man standing); 2 in a super over. */
export function maxWickets(n: number, battingSquadSize: number): number {
  if (isSuperOver(n)) return SUPER_OVER_WICKETS;
  return Math.max(1, battingSquadSize - 1);
}

/** Runs needed to win in innings 2 or 4 (null for innings 1 / 3). */
export function targetFor(n: number, innings: InningsLike[]): number | null {
  if (n !== 2 && n !== 4) return null;
  const prev = innings.find((i) => i.innings_number === n - 1);
  return prev ? prev.total_runs + 1 : null;
}

export type InningsStatus = {
  done: boolean;
  reason?: "overs" | "all_out" | "target";
  ballsLeft: number | null;
  target: number | null;
  runsNeeded: number | null;
};

export function inningsStatus(
  inn: InningsLike,
  innings: InningsLike[],
  rules: MatchRules,
  battingSquadSize: number
): InningsStatus {
  const n = inn.innings_number;
  const balls = oversToBalls(inn.total_overs);
  const limit = maxBalls(n, rules);
  const target = targetFor(n, innings);
  const ballsLeft = limit === null ? null : Math.max(0, limit - balls);
  const runsNeeded = target === null ? null : Math.max(0, target - inn.total_runs);
  let reason: InningsStatus["reason"];
  if (target !== null && inn.total_runs >= target) reason = "target";
  else if (inn.total_wickets >= maxWickets(n, battingSquadSize)) reason = "all_out";
  else if (ballsLeft === 0) reason = "overs";
  return { done: Boolean(reason), reason, ballsLeft, target, runsNeeded };
}

export type MatchResult = {
  winner: string | null;
  tie: boolean;
  text: string;
};

/**
 * Result of a pair of innings (1+2, or super over 3+4).
 * Chasing side wins by wickets left; side batting first wins by runs.
 */
export function resultOf(
  first: InningsLike,
  second: InningsLike,
  chasingSquadSize: number,
  teamName: (id: string) => string
): MatchResult {
  const superOver = isSuperOver(second.innings_number);
  if (second.total_runs > first.total_runs) {
    const left = maxWickets(second.innings_number, chasingSquadSize) - second.total_wickets;
    return {
      winner: second.batting_team_id,
      tie: false,
      text: superOver
        ? `${teamName(second.batting_team_id)} won the super over`
        : `${teamName(second.batting_team_id)} won by ${left} wicket${left === 1 ? "" : "s"}`,
    };
  }
  if (first.total_runs > second.total_runs) {
    const by = first.total_runs - second.total_runs;
    return {
      winner: first.batting_team_id,
      tie: false,
      text: superOver
        ? `${teamName(first.batting_team_id)} won the super over`
        : `${teamName(first.batting_team_id)} won by ${by} run${by === 1 ? "" : "s"}`,
    };
  }
  return {
    winner: null,
    tie: true,
    text: superOver ? "Super over tied — points shared" : "Match tied",
  };
}

export type BowlingLike = { player_id: string; overs: number };

/**
 * Who may bowl the next over: not the bowler of the last over, and not anyone
 * who has used their overs. Falls back to everyone rather than blocking play.
 */
export function eligibleBowlers<T extends { id: string }>(
  fielders: T[],
  bowling: BowlingLike[],
  prevBowler: string | undefined,
  oversPerBowler: number
): { list: T[]; relaxed: boolean } {
  const done = (id: string) => {
    const row = bowling.find((b) => b.player_id === id);
    return row ? oversToBalls(row.overs) >= oversPerBowler * 6 : false;
  };
  const strict = fielders.filter((p) => p.id !== prevBowler && !done(p.id));
  if (strict.length > 0) return { list: strict, relaxed: false };
  const notPrev = fielders.filter((p) => p.id !== prevBowler);
  return { list: notPrev.length > 0 ? notPrev : fielders, relaxed: true };
}

export type DismissalKind =
  | "bowled"
  | "caught"
  | "stumped"
  | "hit_wicket"
  | "run_out"
  | "retired_hurt"
  | "retired_out";

/** Scorecard text, e.g. "c Ravi b Om", "c & b Om", "st Ravi b Om". */
export function dismissalLabel(
  kind: DismissalKind,
  bowler: string,
  fielder?: string,
  fielderIsBowler = false
): string {
  switch (kind) {
    case "bowled":
      return `b ${bowler}`;
    case "caught":
      return fielderIsBowler ? `c & b ${bowler}` : `c ${fielder ?? "?"} b ${bowler}`;
    case "stumped":
      return `st ${fielder ?? "?"} b ${bowler}`;
    case "hit_wicket":
      return `hit wicket b ${bowler}`;
    case "run_out":
      return fielder ? `run out (${fielder})` : "run out";
    case "retired_hurt":
      return "retired hurt";
    case "retired_out":
      return "retired out";
  }
}

/** Bowler gets the wicket for these. */
export const creditsBowler = (k: DismissalKind) =>
  k === "bowled" || k === "caught" || k === "stumped" || k === "hit_wicket";

/** On a free hit the striker can only be run out (Law 21.19 / playing conditions). */
export const allowedOnFreeHit = (k: DismissalKind) =>
  k === "run_out" || k === "retired_hurt" || k === "retired_out";

/** A retired-hurt batter may come back; everyone else with a dismissal is out. */
export const isOut = (dismissal: string | null | undefined) =>
  Boolean(dismissal) && dismissal !== "retired hurt";

// ── Net run rate ─────────────────────────────────────────────────────────────

export type NrrInnings = InningsLike & { match_id: string };

/**
 * NRR = runs scored per over − runs conceded per over, over completed main
 * innings (super overs excluded). An all-out side is charged its full overs.
 */
export function netRunRates(
  matches: { id: string; overs_limit?: number | null }[],
  innings: NrrInnings[],
  squadSize: (matchId: string, teamId: string) => number
): Map<string, number> {
  const agg = new Map<string, { rf: number; bf: number; ra: number; bb: number }>();
  const get = (t: string) => {
    let a = agg.get(t);
    if (!a) agg.set(t, (a = { rf: 0, bf: 0, ra: 0, bb: 0 }));
    return a;
  };
  for (const m of matches) {
    const pair = innings
      .filter((i) => i.match_id === m.id && i.innings_number <= 2)
      .sort((a, b) => a.innings_number - b.innings_number);
    if (pair.length !== 2) continue;
    const [a, b] = pair;
    const charged = (i: NrrInnings) => {
      const balls = oversToBalls(i.total_overs);
      const allOut = i.total_wickets >= maxWickets(i.innings_number, squadSize(m.id, i.batting_team_id));
      return allOut && m.overs_limit ? m.overs_limit * 6 : balls;
    };
    const ba = charged(a);
    const bb = charged(b);
    const ta = get(a.batting_team_id);
    const tb = get(b.batting_team_id);
    ta.rf += a.total_runs; ta.bf += ba; ta.ra += b.total_runs; ta.bb += bb;
    tb.rf += b.total_runs; tb.bf += bb; tb.ra += a.total_runs; tb.bb += ba;
  }
  const out = new Map<string, number>();
  for (const [t, a] of agg) {
    if (a.bf === 0 || a.bb === 0) continue;
    out.set(t, (a.rf / a.bf) * 6 - (a.ra / a.bb) * 6);
  }
  return out;
}

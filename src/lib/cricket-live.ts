export type CricketLiveState = {
  inningsId: string;
  inningsNumber: 1 | 2 | 3 | 4;
  battingTeamId: string;
  striker: string;
  nonStriker: string;
  bowler: string;
  nextOrder: number;
  /** Legal balls bowled in the current over (0–5; becomes 6 then resets) */
  ballsInOver: number;
  /** Bowler of the over just finished: can't bowl the next one. */
  prevBowler?: string;
  /** Next delivery is a free hit (after a no ball; carries over wides/no balls). */
  freeHit?: boolean;
  /** Runs conceded by the bowler in the current over (for maidens). */
  overRuns?: number;
};

export type BallResult = {
  live: CricketLiveState;
  overComplete: boolean;
  /** The over just completed conceded no runs. */
  maiden: boolean;
};

export type RunOutEnd = "striker_end" | "non_striker_end";

/** Over finished: batters change ends, bowler must be replaced. */
function endOver(live: CricketLiveState): CricketLiveState {
  return {
    ...swapStriker(live),
    ballsInOver: 0,
    prevBowler: live.bowler,
    bowler: "",
    overRuns: 0,
  };
}

/** Counts a legal ball; ends the over on the 6th. */
function legalBall(live: CricketLiveState): BallResult {
  const next = { ...live, ballsInOver: live.ballsInOver + 1 };
  if (next.ballsInOver >= 6) {
    return { live: endOver(next), overComplete: true, maiden: (next.overRuns ?? 0) === 0 };
  }
  return { live: next, overComplete: false, maiden: false };
}

export function swapStriker(live: CricketLiveState): CricketLiveState {
  return {
    ...live,
    striker: live.nonStriker,
    nonStriker: live.striker,
  };
}

/** After a legal delivery with runs scored by the batsmen */
export function afterLegalRuns(live: CricketLiveState, runs: number): BallResult {
  let next: CricketLiveState = {
    ...live,
    freeHit: false,
    overRuns: (live.overRuns ?? 0) + runs,
  };
  if (runs % 2 === 1) next = swapStriker(next);
  return legalBall(next);
}

/** Wide: runs to the bowler's over, not a legal ball; a pending free hit stays. */
export function afterWide(live: CricketLiveState, wideRuns = 1): CricketLiveState {
  return { ...live, overRuns: (live.overRuns ?? 0) + wideRuns };
}

/** No ball (+1 penalty, plus runs off the bat): next ball is a free hit. */
export function afterNoBall(live: CricketLiveState, batRuns: number): CricketLiveState {
  let next: CricketLiveState = {
    ...live,
    freeHit: true,
    overRuns: (live.overRuns ?? 0) + 1 + batRuns,
  };
  if (batRuns % 2 === 1) next = swapStriker(next);
  return next;
}

/** Kept for callers that only need runs + legal-ball handling (no wicket). */
export function afterRunoutRuns(
  live: CricketLiveState,
  runs: number,
  legal: boolean
): { live: CricketLiveState; overComplete: boolean } {
  let next = { ...live };
  if (runs % 2 === 1) next = swapStriker(next);
  if (!legal) return { live: next, overComplete: false };
  const r = legalBall(next);
  return { live: r.live, overComplete: r.overComplete };
}

/**
 * After a dismissal. Bowled/caught/stumped/hit wicket: the striker is out and
 * the new batter comes in at the striker's end. Run out: the scorer says at
 * which end the wicket was broken; the new batter goes there and the not-out
 * batter is at the other end. At the end of an over the ends then change.
 */
export function afterDismissal(
  live: CricketLiveState,
  outId: string,
  runs: number,
  legal: boolean,
  opts: { noBall?: boolean; end?: RunOutEnd } = {}
): BallResult & { fillSlot: "striker" | "non_striker" } {
  const pen = opts.noBall ? 1 : 0;
  const notOut = outId === live.striker ? live.nonStriker : live.striker;
  const brokenEnd: RunOutEnd =
    opts.end ?? (outId === live.striker ? "striker_end" : "non_striker_end");
  let next: CricketLiveState = {
    ...live,
    striker: brokenEnd === "striker_end" ? "" : notOut,
    nonStriker: brokenEnd === "striker_end" ? notOut : "",
    freeHit: opts.noBall ? true : legal ? false : live.freeHit,
    overRuns: (live.overRuns ?? 0) + runs + pen,
  };
  let overComplete = false;
  let maiden = false;
  if (legal) {
    const r = legalBall(next);
    next = r.live;
    overComplete = r.overComplete;
    maiden = r.maiden;
  }
  return {
    live: next,
    overComplete,
    maiden,
    fillSlot: next.striker === "" ? "striker" : "non_striker",
  };
}

/** Retirement (hurt or out) happens between balls: just frees the slot. */
export function afterRetirement(live: CricketLiveState, outId: string): CricketLiveState {
  return {
    ...live,
    striker: live.striker === outId ? "" : live.striker,
    nonStriker: live.nonStriker === outId ? "" : live.nonStriker,
  };
}

export type CricketLiveState = {
  inningsId: string;
  inningsNumber: 1 | 2;
  battingTeamId: string;
  striker: string;
  nonStriker: string;
  bowler: string;
  nextOrder: number;
  /** Legal balls bowled in the current over (0–5; becomes 6 then resets) */
  ballsInOver: number;
  /** Bowler of the over just finished: can't bowl the next one. */
  prevBowler?: string;
};

/** Over finished: batters change ends, bowler must be replaced. */
function endOver(live: CricketLiveState): CricketLiveState {
  return {
    ...swapStriker(live),
    ballsInOver: 0,
    prevBowler: live.bowler,
    bowler: "",
  };
}

export function swapStriker(live: CricketLiveState): CricketLiveState {
  return {
    ...live,
    striker: live.nonStriker,
    nonStriker: live.striker,
  };
}

/** After a legal delivery with runs scored by the batsmen */
export function afterLegalRuns(
  live: CricketLiveState,
  runs: number
): { live: CricketLiveState; overComplete: boolean } {
  let next = { ...live };
  if (runs % 2 === 1) next = swapStriker(next);
  next.ballsInOver += 1;
  let overComplete = false;
  if (next.ballsInOver >= 6) {
    overComplete = true;
    next = endOver(next);
  }
  return { live: next, overComplete };
}

export function afterRunoutRuns(
  live: CricketLiveState,
  runs: number,
  legalBall: boolean
): { live: CricketLiveState; overComplete: boolean } {
  let next = { ...live };
  if (runs % 2 === 1) next = swapStriker(next);
  let overComplete = false;
  if (legalBall) {
    next.ballsInOver += 1;
    if (next.ballsInOver >= 6) {
      overComplete = true;
      next = endOver(next);
    }
  }
  return { live: next, overComplete };
}
/**
 * After a dismissal (with any runs completed before it). Works out the crease
 * from the state *after* runs and any end-of-over swap, so the empty slot is
 * where the out batter actually was.
 */
export function afterDismissal(
  live: CricketLiveState,
  outId: string,
  runs: number,
  legalBall: boolean
): {
  live: CricketLiveState;
  overComplete: boolean;
  fillSlot: "striker" | "non_striker";
} {
  const { live: nl, overComplete } = afterRunoutRuns(live, runs, legalBall);
  return {
    live: {
      ...nl,
      striker: nl.striker === outId ? "" : nl.striker,
      nonStriker: nl.nonStriker === outId ? "" : nl.nonStriker,
    },
    overComplete,
    fillSlot: nl.striker === outId ? "striker" : "non_striker",
  };
}
